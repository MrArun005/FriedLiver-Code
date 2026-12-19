// The installed FriedLiver, when a suite runs inside it (test/release/run.mjs): its extension's own classes and its
// bin/ folder. Under vitest (the source tree) this is undefined and the suites build what they need from source.
export interface Installed {
  /** The installed extension's bin/ (the Mac's friedliver-ui, friedliver-pointer and friedliver-screen). */
  bin: string;
  /** "FriedLiver 1.142.0 (extension 0.1.2)" and where it is, for the log. */
  what: string;
}

export const installed: Installed | undefined = (globalThis as { __FRIEDLIVER_INSTALLED__?: Installed }).__FRIEDLIVER_INSTALLED__;
