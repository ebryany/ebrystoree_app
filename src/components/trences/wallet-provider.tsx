import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, ShieldCheck, Wallet, X } from "lucide-react";
import { toast } from "sonner";

import type { RealWalletHoldingsSnapshot } from "@/lib/trences-web3-exec.server";
import {
  createTrencesSiwsChallengeFn,
  getTrencesRealWalletHoldingsFn,
  verifyTrencesSiwsSignatureFn,
} from "@/lib/trences.functions";
import { shortAddr } from "./trences-context";

type StandardWalletLike = {
  name: string;
  icon?: string;
  chains?: readonly string[];
  accounts?: ReadonlyArray<{ address: string; publicKey?: Uint8Array }>;
  features: Record<string, any>;
};

export type DetectedSolanaWallet = {
  id: string;
  name: string;
  icon?: string;
  kind: "standard" | "legacy";
};

export type TrencesWalletContextValue = {
  detectedWallets: DetectedSolanaWallet[];
  connectedWalletName: string | null;
  walletAddress: string | null;
  siwsVerified: boolean;
  siwsBusy: boolean;
  connecting: boolean;
  holdings: RealWalletHoldingsSnapshot | null;
  holdingsLoading: boolean;
  sessionSpentSol: number;
  sessionCapSol: number;
  setSessionCapSol: (cap: number) => void;
  recordSessionSpend: (sol: number) => void;
  walletModalOpen: boolean;
  setWalletModalOpen: (open: boolean) => void;
  connectWallet: (walletId: string) => Promise<void>;
  disconnectWallet: () => Promise<void>;
  verifySiwsOwnership: () => Promise<boolean>;
  signTransactionBase64: (unsignedTxBase64: string) => Promise<string>;
  refreshHoldings: () => Promise<void>;
};

const TrencesWalletContext = createContext<TrencesWalletContextValue | null>(null);

export function useTrencesWallet(): TrencesWalletContextValue {
  const ctx = useContext(TrencesWalletContext);
  if (!ctx) {
    throw new Error("useTrencesWallet must be used inside TrencesWalletProvider.");
  }
  return ctx;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = window.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return window.btoa(bin);
}

function isSolanaStandardWallet(w: StandardWalletLike): boolean {
  const hasSolChain = Array.isArray(w.chains) && w.chains.some((c) => String(c).startsWith("solana:"));
  const hasConnect = Boolean(w.features?.["standard:connect"]);
  const hasSign = Boolean(w.features?.["solana:signTransaction"] || w.features?.["solana:signAndSendTransaction"]);
  return hasConnect && (hasSolChain || hasSign);
}

export function TrencesWalletProvider({ children }: { children: ReactNode }) {
  const createSiwsFn = useServerFn(createTrencesSiwsChallengeFn);
  const verifySiwsFn = useServerFn(verifyTrencesSiwsSignatureFn);
  const getHoldingsFn = useServerFn(getTrencesRealWalletHoldingsFn);

  const [detectedWallets, setDetectedWallets] = useState<DetectedSolanaWallet[]>([]);
  const [connectedWalletName, setConnectedWalletName] = useState<string | null>(null);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [siwsVerified, setSiwsVerified] = useState(false);
  const [siwsBusy, setSiwsBusy] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [sessionSpentSol, setSessionSpentSol] = useState(0);
  const [sessionCapSol, setSessionCapSol] = useState(2.0);

  const standardRegistryRef = useRef<Map<string, StandardWalletLike>>(new Map());
  const activeStandardRef = useRef<{ wallet: StandardWalletLike; account: any } | null>(null);
  const activeLegacyRef = useRef<any>(null);

  // Discover Solana Wallet Standard wallets + legacy injected providers (client-only)
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let alive = true;

    const rebuildList = (stdWallets: ReadonlyArray<StandardWalletLike>) => {
      if (!alive) return;
      const map = new Map<string, StandardWalletLike>();
      const list: DetectedSolanaWallet[] = [];

      for (const w of stdWallets) {
        if (!isSolanaStandardWallet(w)) continue;
        const id = `std:${w.name.toLowerCase()}`;
        if (!map.has(id)) {
          map.set(id, w);
          list.push({ id, name: w.name, icon: w.icon, kind: "standard" });
        }
      }

      const win = window as any;
      if (win?.phantom?.solana?.isPhantom && !list.some((x) => x.name.toLowerCase().includes("phantom"))) {
        list.push({ id: "legacy:phantom", name: "Phantom", kind: "legacy" });
      }
      if (win?.solflare?.isSolflare && !list.some((x) => x.name.toLowerCase().includes("solflare"))) {
        list.push({ id: "legacy:solflare", name: "Solflare", kind: "legacy" });
      }
      if (win?.backpack?.isBackpack && !list.some((x) => x.name.toLowerCase().includes("backpack"))) {
        list.push({ id: "legacy:backpack", name: "Backpack", kind: "legacy" });
      }

      standardRegistryRef.current = map;
      setDetectedWallets(list);
    };

    void import("@wallet-standard/core")
      .then(({ getWallets }) => {
        if (!alive) return;
        const api = getWallets();
        rebuildList(api.get() as unknown as StandardWalletLike[]);
        const offReg = api.on("register", () => rebuildList(api.get() as unknown as StandardWalletLike[]));
        const offUnreg = api.on("unregister", () => rebuildList(api.get() as unknown as StandardWalletLike[]));
        cleanup = () => {
          offReg();
          offUnreg();
        };
      })
      .catch(() => {
        rebuildList([]);
      });

    return () => {
      alive = false;
      cleanup?.();
    };
  }, []);

  const {
    data: holdingsRes,
    isLoading: holdingsLoading,
    refetch: refetchHoldings,
  } = useQuery({
    queryKey: ["trences-real-wallet-holdings", walletAddress],
    queryFn: () => getHoldingsFn({ data: { walletAddress: walletAddress! } }),
    enabled: Boolean(walletAddress),
    staleTime: 18_000,
    refetchInterval: 30_000,
  });

  const holdings = holdingsRes && holdingsRes.ok ? holdingsRes.snapshot : null;

  const refreshHoldings = useCallback(async () => {
    if (!walletAddress) return;
    await refetchHoldings();
  }, [walletAddress, refetchHoldings]);

  const connectWallet = useCallback(async (walletId: string) => {
    setConnecting(true);
    try {
      if (walletId.startsWith("std:")) {
        const w = standardRegistryRef.current.get(walletId);
        if (!w) {
          toast.error("Ekstensi wallet tidak ditemukan di browser.");
          return;
        }
        const connectFeature = w.features["standard:connect"];
        const res = await connectFeature.connect();
        const account = res?.accounts?.[0] ?? w.accounts?.[0];
        if (!account?.address) {
          toast.error("Wallet tidak mengembalikan alamat publik Solana.");
          return;
        }
        activeStandardRef.current = { wallet: w, account };
        activeLegacyRef.current = null;
        setConnectedWalletName(w.name);
        setWalletAddress(String(account.address));
        setSiwsVerified(false);
        setWalletModalOpen(false);
        toast.success(`Wallet ${w.name} terhubung (${shortAddr(String(account.address))}).`);
        return;
      }

      const win = window as any;
      const provider =
        walletId === "legacy:phantom"
          ? win?.phantom?.solana
          : walletId === "legacy:solflare"
            ? win?.solflare
            : walletId === "legacy:backpack"
              ? win?.backpack
              : null;

      if (!provider) {
        toast.error("Ekstensi wallet belum terpasang di browser ini.");
        return;
      }
      const resp = await provider.connect();
      const pubkey = resp?.publicKey?.toBase58?.() ?? provider.publicKey?.toBase58?.();
      if (!pubkey) {
        toast.error("Gagal membaca alamat publik wallet.");
        return;
      }
      activeLegacyRef.current = provider;
      activeStandardRef.current = null;
      setConnectedWalletName(walletId.replace("legacy:", "").toUpperCase());
      setWalletAddress(String(pubkey));
      setSiwsVerified(false);
      setWalletModalOpen(false);
      toast.success(`Wallet terhubung (${shortAddr(String(pubkey))}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Koneksi wallet dibatalkan pengguna.";
      toast.error(msg);
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnectWallet = useCallback(async () => {
    try {
      if (activeStandardRef.current?.wallet.features["standard:disconnect"]) {
        await activeStandardRef.current.wallet.features["standard:disconnect"].disconnect();
      } else if (activeLegacyRef.current?.disconnect) {
        await activeLegacyRef.current.disconnect();
      }
    } catch {
      // Ignore provider disconnect errors
    } finally {
      activeStandardRef.current = null;
      activeLegacyRef.current = null;
      setConnectedWalletName(null);
      setWalletAddress(null);
      setSiwsVerified(false);
      setSessionSpentSol(0);
    }
  }, []);

  const verifySiwsOwnership = useCallback(async (): Promise<boolean> => {
    if (!walletAddress) {
      toast.error("Hubungkan wallet Solana terlebih dahulu.");
      return false;
    }
    setSiwsBusy(true);
    try {
      const chRes = await createSiwsFn({ data: { walletAddress } });
      if (!chRes.ok) {
        toast.error(chRes.error);
        return false;
      }

      const msgBytes = new TextEncoder().encode(chRes.challenge.message);
      let sigBytes: Uint8Array | null = null;

      if (activeStandardRef.current) {
        const { wallet, account } = activeStandardRef.current;
        const signMsgFeature = wallet.features["solana:signMessage"];
        if (!signMsgFeature) {
          toast.error("Wallet ini tidak mendukung tanda tangan pesan (solana:signMessage).");
          return false;
        }
        const [signed] = await signMsgFeature.signMessage({ account, message: msgBytes });
        sigBytes = signed?.signature ? new Uint8Array(signed.signature) : null;
      } else if (activeLegacyRef.current?.signMessage) {
        const res = await activeLegacyRef.current.signMessage(msgBytes, "utf8");
        sigBytes = res?.signature ? new Uint8Array(res.signature) : new Uint8Array(res);
      }

      if (!sigBytes || sigBytes.length !== 64) {
        toast.error("Tanda tangan pesan SIWS gagal atau dibatalkan.");
        return false;
      }

      const verRes = await verifySiwsFn({
        data: {
          walletAddress,
          challengeToken: chRes.challenge.challengeToken,
          signatureBase64: bytesToBase64(sigBytes),
        },
      });
      if (!verRes.ok) {
        toast.error(verRes.error);
        return false;
      }
      setSiwsVerified(true);
      toast.success("Bukti kepemilikan Ed25519 (SIWS) terverifikasi di server.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verifikasi SIWS dibatalkan.");
      return false;
    } finally {
      setSiwsBusy(false);
    }
  }, [walletAddress, createSiwsFn, verifySiwsFn]);

  const signTransactionBase64 = useCallback(async (unsignedTxBase64: string): Promise<string> => {
    const rawTxBytes = base64ToBytes(unsignedTxBase64);

    if (activeStandardRef.current) {
      const { wallet, account } = activeStandardRef.current;
      const signTxFeature = wallet.features["solana:signTransaction"];
      if (!signTxFeature) {
        throw new Error("Ekstensi wallet tidak mendukung solana:signTransaction.");
      }
      const outputs = await signTxFeature.signTransaction({
        account,
        transaction: rawTxBytes,
        chain: "solana:mainnet",
      });
      const signedBytes = outputs?.[0]?.signedTransaction;
      if (!signedBytes) {
        throw new Error("Wallet tidak mengembalikan transaksi bertanda tangan.");
      }
      return bytesToBase64(new Uint8Array(signedBytes));
    }

    throw new Error("Hubungkan wallet Solana berstandar Wallet Standard (Phantom / Solflare / Backpack) terlebih dahulu.");
  }, []);

  const recordSessionSpend = useCallback((sol: number) => {
    if (Number.isFinite(sol) && sol > 0) {
      setSessionSpentSol((prev) => Number((prev + sol).toFixed(4)));
    }
  }, []);

  const value = useMemo<TrencesWalletContextValue>(
    () => ({
      detectedWallets,
      connectedWalletName,
      walletAddress,
      siwsVerified,
      siwsBusy,
      connecting,
      holdings,
      holdingsLoading,
      sessionSpentSol,
      sessionCapSol,
      setSessionCapSol,
      recordSessionSpend,
      walletModalOpen,
      setWalletModalOpen,
      connectWallet,
      disconnectWallet,
      verifySiwsOwnership,
      signTransactionBase64,
      refreshHoldings,
    }),
    [
      detectedWallets,
      connectedWalletName,
      walletAddress,
      siwsVerified,
      siwsBusy,
      connecting,
      holdings,
      holdingsLoading,
      sessionSpentSol,
      sessionCapSol,
      recordSessionSpend,
      walletModalOpen,
      connectWallet,
      disconnectWallet,
      verifySiwsOwnership,
      signTransactionBase64,
      refreshHoldings,
    ],
  );

  return (
    <TrencesWalletContext.Provider value={value}>
      {children}

      {walletModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hubungkan Dompet Solana Non-Custodial"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWalletModalOpen(false);
          }}
        >
          <div className="trn-panel w-full max-w-md space-y-4 p-4">
            <div className="flex items-center justify-between border-b border-[var(--trn-border)] pb-2.5">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[var(--trn-accent)]" />
                <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
                  Connect Solana Wallet (Non-Custodial)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                aria-label="Tutup dialog dompet"
                className="trn-btn-subtle grid h-7 w-7 place-items-center text-[var(--trn-ink-muted)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {walletAddress ? (
              <div className="space-y-3 text-xs">
                <div className="trn-card p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--trn-ink)]">{connectedWalletName}</span>
                    {siwsVerified ? (
                      <span className="trn-tag trn-tag-up trn-mono">SIWS VERIFIED</span>
                    ) : (
                      <span className="trn-tag trn-tag-warn trn-mono">BELUM SIWS</span>
                    )}
                  </div>
                  <div className="trn-mono text-[11px] text-[var(--trn-ink-muted)] break-all">
                    {walletAddress}
                  </div>
                  <div className="trn-mono text-[11px] text-[var(--trn-ink)]">
                    Saldo On-Chain:{" "}
                    <strong>{holdings ? `${holdings.solBalance.toFixed(4)} SOL` : "Memuat..."}</strong>
                  </div>
                </div>

                <div className="trn-card p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--trn-ink-muted)]">Batas Beli Sesi (Session Cap SOL)</span>
                    <span className="trn-mono text-[var(--trn-ink)]">
                      Terpakai {sessionSpentSol.toFixed(3)} / {sessionCapSol.toFixed(2)} SOL
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0.05}
                    max={25}
                    step={0.1}
                    value={sessionCapSol}
                    onChange={(e) => setSessionCapSol(Math.max(0.05, Number(e.target.value) || 0.5))}
                    aria-label="Batas belanja SOL per sesi"
                    className="trn-input trn-mono h-8 w-full px-2.5 text-xs"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  {!siwsVerified && (
                    <button
                      type="button"
                      disabled={siwsBusy}
                      onClick={() => void verifySiwsOwnership()}
                      className="trn-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 h-8 px-3 text-xs"
                    >
                      {siwsBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                      Verifikasi SIWS (Ed25519)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void disconnectWallet()}
                    className="trn-tag trn-tag-down h-8 flex-1 cursor-pointer justify-center text-xs font-bold"
                  >
                    Putuskan Wallet
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-[11px] leading-relaxed text-[var(--trn-ink-muted)]">
                  Hubungkan dompet Solana standar (Phantom, Solflare, Backpack). Server tidak pernah menyimpan private
                  key; setiap transaksi real disimulasikan lalu ditandatangani langsung di ekstensi dompet Anda.
                </p>

                {detectedWallets.length > 0 ? (
                  <div className="space-y-1.5">
                    {detectedWallets.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={connecting}
                        onClick={() => void connectWallet(w.id)}
                        className="trn-card flex w-full items-center justify-between px-3 py-2.5 text-left"
                      >
                        <div className="flex items-center gap-2.5">
                          {w.icon ? (
                            <img src={w.icon} alt="" className="h-5 w-5 rounded" />
                          ) : (
                            <Wallet className="h-4 w-4 text-[var(--trn-accent)]" />
                          )}
                          <span className="font-semibold text-[var(--trn-ink)]">{w.name}</span>
                        </div>
                        <span className="trn-mono text-[10px] uppercase text-[var(--trn-up)]">
                          {connecting ? "..." : "TERDETEKSI"}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="trn-card space-y-2 p-3">
                    <div className="font-semibold text-[var(--trn-ink)]">
                      Belum ada ekstensi dompet Solana terdeteksi di browser ini.
                    </div>
                    <p className="text-[11px] text-[var(--trn-ink-dim)]">
                      Pasang salah satu ekstensi non-custodial resmi berikut lalu muat ulang halaman:
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {[
                        { label: "Phantom", href: "https://phantom.app/" },
                        { label: "Solflare", href: "https://solflare.com/" },
                        { label: "Backpack", href: "https://backpack.app/" },
                      ].map((item) => (
                        <a
                          key={item.label}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="trn-btn-subtle inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {item.label} <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div className="trn-surface-bar rounded-lg border border-[var(--trn-border)] p-2.5 text-[10px] text-[var(--trn-ink-dim)]">
                  Praktik aman: gunakan dompet khusus trading (burner hot wallet) dengan modal terpisah dari Cold Vault
                  utama, dan sisakan minimal 0,01 SOL untuk rent akun SPL.
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </TrencesWalletContext.Provider>
  );
}
