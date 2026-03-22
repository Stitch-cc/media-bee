declare module 'mpd-parser' {
  export function parse(manifestString: string, options?: Record<string, unknown>): unknown;
}
