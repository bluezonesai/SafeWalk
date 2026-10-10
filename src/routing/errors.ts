export class RoutingError extends Error {
  readonly code: string;
  readonly userMessage: string;
  constructor(code: string, userMessage: string, detail?: string) {
    super(detail ?? userMessage);
    this.name = 'RoutingError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

/** Map Valhalla error codes to plain-language messages. */
export function valhallaErrorMessage(errorCode: number | undefined, raw: string | undefined): string {
  switch (errorCode) {
    case 171:
    case 170:
      return 'No walkable path could be found near one of your points. Try moving the marker closer to a street or path.';
    case 442:
      return 'No pedestrian route could be found between these points. One of them may be in an area without walkable connections.';
    case 154:
      return 'This route is longer than the public routing service allows for walking. Try a closer destination.';
    case 120:
    case 121:
      return 'Routing request was rejected: a location is missing or invalid.';
    default:
      return raw ? `Routing service error: ${raw}` : 'Routing service returned an unexpected error.';
  }
}
