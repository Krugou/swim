// Build info that next.config.js reads from git (see components/BuildInfo.tsx)
export {};

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      readonly NEXT_PUBLIC_APP_VERSION?: string;
      readonly NEXT_PUBLIC_COMMIT_SHA?: string;
      readonly NEXT_PUBLIC_COMMIT_DATE?: string;
      readonly NEXT_PUBLIC_COMMIT_MESSAGE?: string;
      readonly NEXT_PUBLIC_BUILD_TIME?: string;
    }
  }
}
