type FetchHandler<Environment> = (
  request: Request,
  environment?: Environment,
) => Response | Promise<Response>;

const WILDCARD_BIND_ADDRESSES = new Set(["0.0.0.0", "::", "[::]"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const PORT_PATTERN = /^\d+$/;

const isIpv6Literal = (value: string) => {
  if (!value.includes(":")) return false;
  try {
    new URL(`http://[${value}]`);
    return true;
  } catch {
    return false;
  }
};

type ParsedHost = { kind: "ip"; address: string } | { kind: "name"; name: string };

const parseHost = (rawHost: string): ParsedHost | undefined => {
  const host = rawHost.trim().toLowerCase();
  if (host === "") return undefined;

  if (host.startsWith("[")) {
    const closing = host.indexOf("]");
    if (closing === -1) return undefined;
    const rest = host.slice(closing + 1);
    if (rest !== "" && !(rest.startsWith(":") && PORT_PATTERN.test(rest.slice(1)))) {
      return undefined;
    }
    const address = host.slice(1, closing);
    return isIpv6Literal(address) ? { kind: "ip", address } : undefined;
  }

  if (isIpv6Literal(host)) return { kind: "ip", address: host };

  const [name = "", port, ...extra] = host.split(":");
  if (extra.length > 0) return undefined;
  if (port !== undefined && !PORT_PATTERN.test(port)) return undefined;

  const normalized = name.endsWith(".") ? name.slice(0, -1) : name;
  if (normalized === "") return undefined;
  if (IPV4_PATTERN.test(normalized)) return { kind: "ip", address: normalized };
  return { kind: "name", name: normalized };
};

const matchesAllowedEntry = (name: string, entry: string) => {
  const normalizedEntry = entry.trim().toLowerCase();
  if (normalizedEntry === "") return false;
  if (normalizedEntry.startsWith(".")) {
    return name === normalizedEntry.slice(1) || name.endsWith(normalizedEntry);
  }
  return name === normalizedEntry;
};

const isLoopbackAddress = (address: string) =>
  address.includes(":")
    ? new URL(`http://[${address}]`).hostname === "[::1]"
    : address.startsWith("127.");

const isTrustedName = (name: string, allowedHosts: readonly string[]) =>
  name === "localhost" ||
  name.endsWith(".localhost") ||
  allowedHosts.some((entry) => matchesAllowedEntry(name, entry));

export const isAllowedHost = (
  hostHeader: string | undefined,
  allowedHosts: readonly string[],
): boolean => {
  if (hostHeader === undefined) return false;
  const parsed = parseHost(hostHeader);
  if (parsed === undefined) return false;
  if (parsed.kind === "ip") return true;
  return isTrustedName(parsed.name, allowedHosts);
};

const parseOriginHost = (originHeader: string) => {
  try {
    return new URL(originHeader).host;
  } catch {
    return undefined;
  }
};

// Unlike Host, an IP-literal Origin is not trusted by itself: a page served from
// an attacker's IP address must not be able to reach the API or the terminal.
export const isAllowedOrigin = (
  originHeader: string | undefined,
  requestHost: string | undefined,
  allowedHosts: readonly string[],
): boolean => {
  if (originHeader === undefined) return true;
  const originHost = parseOriginHost(originHeader);
  if (originHost === undefined || originHost === "") return false;
  if (requestHost !== undefined && originHost === requestHost.trim().toLowerCase()) return true;

  const parsed = parseHost(originHost);
  if (parsed === undefined) return false;
  if (parsed.kind === "ip") return isLoopbackAddress(parsed.address);
  return isTrustedName(parsed.name, allowedHosts);
};

export const resolveAllowedHosts = (options: {
  hostname: string;
  allowedHosts: readonly string[];
}): string[] => {
  const hostname = options.hostname.trim().toLowerCase();
  const bindHost = hostname === "" || WILDCARD_BIND_ADDRESSES.has(hostname) ? [] : [hostname];
  return [...bindHost, ...options.allowedHosts];
};

export const isAllowedUpgradeRequest = (
  headers: { host?: string | undefined; origin?: string | undefined },
  allowedHosts: readonly string[],
): boolean =>
  isAllowedHost(headers.host, allowedHosts) &&
  isAllowedOrigin(headers.origin, headers.host, allowedHosts);

const forbidden = (message: string) =>
  new Response(message, {
    status: 403,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  });

export const createHostValidationFetch =
  <Environment>(
    allowedHosts: readonly string[],
    handler: FetchHandler<Environment>,
  ): FetchHandler<Environment> =>
  (request, environment) => {
    const host = request.headers.get("host") ?? undefined;
    if (!isAllowedHost(host, allowedHosts)) {
      return forbidden(
        `Blocked request: host "${host ?? ""}" is not allowed. ` +
          "To access Claude Code Viewer through this host, add it with --allowed-hosts (or CCV_ALLOWED_HOSTS).\n",
      );
    }

    if (!SAFE_METHODS.has(request.method.toUpperCase())) {
      const origin = request.headers.get("origin") ?? undefined;
      if (!isAllowedOrigin(origin, host, allowedHosts)) {
        return forbidden(
          `Blocked request: origin "${origin ?? ""}" is not allowed. ` +
            "To access Claude Code Viewer from this origin, add its host with --allowed-hosts (or CCV_ALLOWED_HOSTS).\n",
        );
      }
    }

    return handler(request, environment);
  };
