#!/usr/bin/env node

/**
 * 🏊 Swim Data Collector
 *
 * Fetches reservation data from all Espoo swimming halls and saves
 * snapshots + aggregated summaries as JSON files.
 *
 * Modeled after aurorawatcher's schedule_bot pattern.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'public', 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'history');
const SUMMARY_DIR = path.join(DATA_DIR, 'summary');
const INDEX_FILE = path.join(DATA_DIR, 'history_index.json');

// ─── Swimming Hall Data (mirrors lib/swimming-halls-data.ts) ────────────────
const swimmingHalls = [
  {
    id: 'matinkylan-uimahalli',
    name: 'Matinkylän uimahalli',
    resources: [
      { id: '1443', name: 'Terapia-allas' },
      { id: '1438', name: 'Kuntosali' },
      { id: '1428', name: '50m, koko allas' },
    ],
  },
  {
    id: 'leppavaaran-uimahalli',
    name: 'Leppävaaran uimahalli',
    resources: [
      { id: '1413', name: 'Terapia-allas' },
      { id: '1389', name: 'Kuntosali' },
      { id: '1390', name: 'Maauimala, koko allas' },
      { id: '1388', name: 'Iso allas, koko allas' },
    ],
  },
  {
    id: 'espoonlahden-uimahalli',
    name: 'Espoonlahden uimahalli',
    resources: [
      { id: '1367', name: 'Kuntosali 1 (yläsali)' },
      { id: '1373', name: 'Vapaaharjoittelukuntosali' },
      { id: '1356', name: '50 m, koko allas' },
    ],
  },
  {
    id: 'keski-espoon-uimahalli',
    name: 'Keski-Espoon uimahalli',
    resources: [
      { id: '1383', name: 'Terapia-allas' },
      { id: '1375', name: 'Kuntosali' },
      { id: '1374', name: 'Iso allas, koko allas' },
    ],
  },
  {
    id: 'olari-uimahalli',
    name: 'Olari uimahalli',
    // The new booking system lists no pool for Olari, only the gym
    resources: [{ id: '1444', name: 'Kuntosali' }],
  },
];

// Espoo's booking system (Enkora). Called directly: CORS does not apply in Node.
const ESPOO_API_BASE = 'https://espoovaraukset.espoo.fi/espoovaraukset/call/';
const ESPOO_SERVICE_ID = '10'; // "Liikuntatilat" (sports facilities)
const FREE_PRACTICE_TYPE = 'Vapaaharjoittelu';
const PLACEHOLDER_TITLE = 'Fake Event'; // filler the server adds for gaps and closed hours
const TIME_ZONE = 'Europe/Helsinki';

// ─── Helpers ────────────────────────────────────────────────────────────────

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`📁 Created directory: ${dir}`);
  }
}

function getDateString(date = new Date()) {
  return date.toISOString().split('T')[0]; // YYYY-MM-DD
}

function helsinkiParts(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  return Object.fromEntries(
    parts.filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]),
  );
}

function helsinkiDateString(date = new Date()) {
  const p = helsinkiParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// The API returns Helsinki wall-clock times ("2026-12-15 14:30:00") without a zone
function parseHelsinkiTime(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value || '');
  if (!m) return new Date(NaN);
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s || 0);
  const p = helsinkiParts(new Date(asUtc));
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - asUtc;
  return new Date(asUtc - offset);
}

async function fetchWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const body = await response.json();
      if (!Array.isArray(body.result)) {
        throw new Error(`API error: ${(body.errors || []).join('; ') || 'no result'}`);
      }
      return body.result;
    } catch (err) {
      console.warn(`  ⚠️  Attempt ${attempt}/${retries} failed: ${err.message}`);
      if (attempt === retries) {
        console.error(`  ❌ All ${retries} attempts failed for ${url}`);
        return null;
      }
      // Wait before retry (exponential backoff)
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

// ─── Fetch Reservation Data ─────────────────────────────────────────────────

/**
 * Fetches today's (Helsinki) reservations for all resources in one request.
 * Returns a map of resourceId -> [{ start: Date, end: Date, title, type }],
 * or null if the request failed.
 */
async function fetchAllReservations(resourceIds, date) {
  const content = JSON.stringify([
    { service_id: ESPOO_SERVICE_ID, resource_id: resourceIds.join(','), date },
  ]);
  const params = new URLSearchParams({ input_format: 'json', output_format: 'json', content });
  const events = await fetchWithRetry(`${ESPOO_API_BASE}asiointi/getreservationevents?${params}`);
  if (!events) return null;

  const byResource = Object.fromEntries(resourceIds.map((id) => [id, []]));
  for (const event of events) {
    if (event.title === PLACEHOLDER_TITLE || event.reservation_type_name === PLACEHOLDER_TITLE) {
      continue;
    }
    const ids = event.resource_ids?.length ? event.resource_ids : [event.resource_id];
    for (const id of ids) {
      byResource[String(id)]?.push({
        start: parseHelsinkiTime(event.start),
        end: parseHelsinkiTime(event.end),
        title: event.title,
        type: event.reservation_type_name,
      });
    }
  }
  return byResource;
}

function analyzeHourlyStatus(reservations) {
  if (!reservations || !Array.isArray(reservations)) {
    return { hours: {}, hasFreeReservation: false };
  }

  const today = helsinkiDateString();
  const hours = {};
  let hasFreeReservation = false;

  // Check hours 6-22 (typical pool operating hours), in Helsinki time
  // so the buckets match the pools' clock whatever the runner's time zone is
  for (let h = 6; h <= 22; h++) {
    const hourStart = parseHelsinkiTime(`${today} ${String(h).padStart(2, '0')}:00:00`);
    const hourEnd = new Date(hourStart.getTime() + 60 * 60 * 1000);

    const isReserved = reservations.some(
      // Overlapping check
      (res) => res.start < hourEnd && res.end > hourStart,
    );

    hours[h] = isReserved;
  }

  // Check for free practice
  hasFreeReservation = reservations.some(
    (res) => res.type === FREE_PRACTICE_TYPE || (res.title && res.title.includes('Vapaaharjoitte')),
  );

  return { hours, hasFreeReservation };
}

// ─── Main Collection ────────────────────────────────────────────────────────

async function collectData() {
  console.log('🏊 Starting swim data collection...');
  console.log(`📅 Date: ${new Date().toISOString()}`);

  ensureDir(HISTORY_DIR);
  ensureDir(SUMMARY_DIR);

  const now = new Date();
  const timestamp = now.toISOString();
  const currentHour = now.getHours();
  const dateStr = getDateString(now);
  const dayOfWeek = now.getDay(); // 0=Sun, 6=Sat

  const snapshot = {
    timestamp,
    hour: currentHour,
    dayOfWeek,
    halls: {},
  };

  const allResourceIds = swimmingHalls.flatMap((hall) => hall.resources.map((r) => r.id));
  const helsinkiDate = helsinkiDateString(now);
  console.log(`📡 Fetching ${allResourceIds.length} resources for ${helsinkiDate}...`);
  const reservationsByResource = await fetchAllReservations(allResourceIds, helsinkiDate);

  for (const hall of swimmingHalls) {
    console.log(`\n🏛️  ${hall.name}`);
    const hallData = { resources: {} };

    for (const resource of hall.resources) {
      const reservations = reservationsByResource?.[resource.id] ?? null;

      if (reservations) {
        const analysis = analyzeHourlyStatus(reservations);
        hallData.resources[resource.id] = {
          name: resource.name,
          ...analysis,
        };
        console.log(
          `  ✅ ${resource.name}: ${reservations.length} reservations, free practice: ${analysis.hasFreeReservation}`,
        );
      } else {
        hallData.resources[resource.id] = {
          name: resource.name,
          hours: {},
          hasFreeReservation: false,
          error: true,
        };
        console.log(`  ❌ ${resource.name}: failed to fetch`);
      }
    }

    snapshot.halls[hall.id] = hallData;
  }

  // ─── Save Daily File ───────────────────────────────────────────────────
  const dailyFile = path.join(HISTORY_DIR, `${dateStr}.json`);
  let dailyData = { date: dateStr, snapshots: [] };

  if (fs.existsSync(dailyFile)) {
    try {
      dailyData = JSON.parse(fs.readFileSync(dailyFile, 'utf-8'));
    } catch {
      console.warn(`⚠️  Could not parse existing daily file, starting fresh`);
    }
  }

  dailyData.snapshots.push(snapshot);
  fs.writeFileSync(dailyFile, JSON.stringify(dailyData, null, 2));
  console.log(`\n💾 Saved daily data to ${dateStr}.json (${dailyData.snapshots.length} snapshots)`);

  // ─── Update History Index ──────────────────────────────────────────────
  updateHistoryIndex();

  // ─── Generate Aggregated Summaries ─────────────────────────────────────
  generateSummaries();

  console.log('\n✅ Data collection complete!');
}

// ─── History Index ──────────────────────────────────────────────────────────

function updateHistoryIndex() {
  const files = fs
    .readdirSync(HISTORY_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();

  const index = {
    lastUpdated: new Date().toISOString(),
    totalDays: files.length,
    files: files.map((f) => f.replace('.json', '')),
    oldestDate: files.length > 0 ? files[0].replace('.json', '') : null,
    newestDate: files.length > 0 ? files[files.length - 1].replace('.json', '') : null,
  };

  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2));
  console.log(`📋 Updated history index: ${files.length} days of data`);
}

// ─── Aggregated Summaries ───────────────────────────────────────────────────

function generateSummaries() {
  const files = fs
    .readdirSync(HISTORY_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  const now = new Date();

  // Generate summaries for different periods
  const periods = [
    { name: 'weekly', days: 7 },
    { name: 'monthly', days: 30 },
    { name: 'yearly', days: 365 },
  ];

  for (const period of periods) {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - period.days);
    const cutoffStr = getDateString(cutoff);

    const relevantFiles = files.filter((f) => f.replace('.json', '') >= cutoffStr);

    if (relevantFiles.length === 0) {
      console.log(`📊 No data for ${period.name} summary yet`);
      continue;
    }

    const summary = buildSummary(relevantFiles, period.name);
    const summaryFile = path.join(SUMMARY_DIR, `${period.name}.json`);
    fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
    console.log(`📊 Generated ${period.name} summary from ${relevantFiles.length} days`);
  }
}

function buildSummary(files, periodName) {
  // Collect hourly reservation counts per hall
  const hallStats = {};

  // Initialize stats for all halls
  for (const hall of swimmingHalls) {
    hallStats[hall.id] = {
      name: hall.name,
      hourCounts: {}, // hour -> { reserved: N, total: N }
      weekdayHourCounts: {}, // hour -> { reserved: N, total: N } (weekdays only)
      weekendHourCounts: {}, // hour -> { reserved: N, total: N } (weekends only)
      totalSnapshots: 0,
    };

    for (let h = 6; h <= 22; h++) {
      hallStats[hall.id].hourCounts[h] = { reserved: 0, total: 0 };
      hallStats[hall.id].weekdayHourCounts[h] = { reserved: 0, total: 0 };
      hallStats[hall.id].weekendHourCounts[h] = { reserved: 0, total: 0 };
    }
  }

  // Process each daily file
  for (const file of files) {
    try {
      const filePath = path.join(HISTORY_DIR, file);
      const dailyData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

      for (const snapshot of dailyData.snapshots || []) {
        const isWeekend = snapshot.dayOfWeek === 0 || snapshot.dayOfWeek === 6;

        for (const [hallId, hallData] of Object.entries(snapshot.halls || {})) {
          if (!hallStats[hallId]) continue;

          hallStats[hallId].totalSnapshots++;

          // Aggregate across all resources for the hall
          for (const [, resourceData] of Object.entries(hallData.resources || {})) {
            if (resourceData.error) continue;

            for (const [hour, isReserved] of Object.entries(resourceData.hours || {})) {
              const h = parseInt(hour);
              if (h < 6 || h > 22) continue;

              hallStats[hallId].hourCounts[h].total++;
              if (isReserved) hallStats[hallId].hourCounts[h].reserved++;

              if (isWeekend) {
                hallStats[hallId].weekendHourCounts[h].total++;
                if (isReserved) hallStats[hallId].weekendHourCounts[h].reserved++;
              } else {
                hallStats[hallId].weekdayHourCounts[h].total++;
                if (isReserved) hallStats[hallId].weekdayHourCounts[h].reserved++;
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn(`⚠️  Error processing ${file}: ${err.message}`);
    }
  }

  // Calculate averages and best/worst hours
  const halls = {};

  for (const [hallId, stats] of Object.entries(hallStats)) {
    const hourlyAverage = {};
    const weekdayAverage = {};
    const weekendAverage = {};

    for (let h = 6; h <= 22; h++) {
      const c = stats.hourCounts[h];
      hourlyAverage[h] = c.total > 0 ? Math.round((c.reserved / c.total) * 100) / 100 : 0;

      const wc = stats.weekdayHourCounts[h];
      weekdayAverage[h] = wc.total > 0 ? Math.round((wc.reserved / wc.total) * 100) / 100 : 0;

      const we = stats.weekendHourCounts[h];
      weekendAverage[h] = we.total > 0 ? Math.round((we.reserved / we.total) * 100) / 100 : 0;
    }

    // Sort hours by reservation rate to find best/worst
    const sortedHours = Object.entries(hourlyAverage)
      .map(([h, rate]) => ({ hour: parseInt(h), rate }))
      .sort((a, b) => a.rate - b.rate);

    halls[hallId] = {
      name: stats.name,
      hourlyAverage,
      weekdayAverage,
      weekendAverage,
      bestHours: sortedHours.slice(0, 3).map((h) => h.hour),
      worstHours: sortedHours
        .slice(-3)
        .reverse()
        .map((h) => h.hour),
      totalSnapshots: stats.totalSnapshots,
    };
  }

  return {
    lastUpdated: new Date().toISOString(),
    period: periodName,
    daysOfData: files.length,
    halls,
  };
}

// ─── Run ────────────────────────────────────────────────────────────────────
collectData().catch((err) => {
  console.error('❌ Fatal error:', err);
  process.exit(1);
});
