import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { resolveNataHref } from "./types";

// The server and the hydrated links must agree on the /nata preview prefix.
const hostname = createIsomorphicFn()
  .server(() => getRequestHeader("host")?.split(":")[0])
  .client(() => window.location.hostname);

export function homeHref(path: string) {
  return resolveNataHref(path, hostname());
}
