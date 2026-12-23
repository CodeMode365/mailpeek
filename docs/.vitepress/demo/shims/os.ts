// Browser stand-in for `node:os`. Only used for the default EHLO name, which the demo never sends.
export function hostname(): string {
  return 'localhost';
}
