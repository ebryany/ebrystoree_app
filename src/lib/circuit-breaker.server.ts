/**
 * Circuit Breaker 3-status standar industri (`CLOSED` -> `OPEN` -> `HALF_OPEN`)
 * beserta helper `withTimeout` untuk mencegah efek domino (cascading hang)
 * saat database atau layanan upstream melambat sementara.
 *
 * Catatan keamanan (Security by Design):
 * - Gunakan Circuit Breaker HANYA untuk jalur baca publik/cache atau telemetri non-kritis.
 * - Jalur finansial, autentikasi, dan RBAC tetap wajib fail-closed (tidak boleh di-bypass).
 */

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerOptions {
  /** Jumlah kegagalan beruntun sebelum sirkuit terbuka (`OPEN`). Default: 5. */
  failureThreshold?: number;
  /** Durasi sirkuit terbuka (ms) sebelum mencoba probe `HALF_OPEN`. Default: 20_000. */
  openDurationMs?: number;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  consecutiveFailures: number;
  totalTrips: number;
  openedAt: number | null;
}

export class CircuitOpenError extends Error {
  readonly circuitName: string;
  constructor(name: string) {
    super(`Circuit breaker "${name}" is OPEN`);
    this.name = "CircuitOpenError";
    this.circuitName = name;
  }
}

export class OperationTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(label: string, timeoutMs: number) {
    super(`Operation "${label}" timed out after ${timeoutMs}ms`);
    this.name = "OperationTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Jalankan promise dengan batas waktu tegas agar satu query macet tidak menahan
 * worker Node.js hingga timeout Nginx (60–120 detik).
 */
export async function withTimeout<T>(
  work: () => Promise<T>,
  timeoutMs: number,
  label = "operation",
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return work();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new OperationTimeoutError(label, timeoutMs));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const registry = new Map<string, CircuitBreaker>();

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly openDurationMs: number;

  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private halfOpenProbeInFlight = false;
  private totalTrips = 0;

  constructor(name: string, options: CircuitBreakerOptions = {}) {
    this.name = name;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 5);
    this.openDurationMs = Math.max(1_000, options.openDurationMs ?? 20_000);
    registry.set(name, this);
  }

  getState(now = Date.now()): CircuitState {
    if (
      this.state === "OPEN" &&
      this.openedAt !== null &&
      now - this.openedAt >= this.openDurationMs
    ) {
      return "HALF_OPEN";
    }
    return this.state;
  }

  snapshot(): CircuitBreakerSnapshot {
    return {
      name: this.name,
      state: this.getState(),
      consecutiveFailures: this.consecutiveFailures,
      totalTrips: this.totalTrips,
      openedAt: this.openedAt,
    };
  }

  reset(): void {
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.halfOpenProbeInFlight = false;
  }

  async execute<T>(work: () => Promise<T>, timeoutMs?: number): Promise<T> {
    const current = this.getState();
    if (current === "OPEN") {
      throw new CircuitOpenError(this.name);
    }
    if (current === "HALF_OPEN") {
      if (this.halfOpenProbeInFlight) {
        throw new CircuitOpenError(this.name);
      }
      this.state = "HALF_OPEN";
      this.halfOpenProbeInFlight = true;
    }

    try {
      const result =
        timeoutMs && timeoutMs > 0 ? await withTimeout(work, timeoutMs, this.name) : await work();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    } finally {
      if (this.halfOpenProbeInFlight) {
        this.halfOpenProbeInFlight = false;
      }
    }
  }

  private onSuccess(): void {
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = null;
  }

  private onFailure(): void {
    if (this.state === "HALF_OPEN") {
      this.trip();
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.trip();
    }
  }

  private trip(): void {
    this.state = "OPEN";
    this.openedAt = Date.now();
    this.totalTrips += 1;
  }
}

export function getCircuitBreaker(
  name: string,
  options?: CircuitBreakerOptions,
): CircuitBreaker {
  const existing = registry.get(name);
  if (existing) return existing;
  return new CircuitBreaker(name, options);
}

export function getCircuitBreakerRegistrySnapshot(): CircuitBreakerSnapshot[] {
  return Array.from(registry.values()).map((cb) => cb.snapshot());
}

export function _resetCircuitBreakersForTest(): void {
  for (const cb of registry.values()) {
    cb.reset();
  }
}
