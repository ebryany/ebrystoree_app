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
import { toast } from "sonner";

import { shortAddr } from "./trences-context";

type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

export type DetectedEvmWallet = {
  id: string;
  name: string;
  icon?: string;
};

export type TrencesEvmWalletContextValue = {
  detectedEvmWallets: DetectedEvmWallet[];
  evmAddress: string | null;
  evmWalletName: string | null;
  evmChainId: number | null;
  connectingEvm: boolean;
  connectEvmWallet: (id?: string) => Promise<void>;
  disconnectEvmWallet: () => void;
  switchEvmChain: (chainId: number) => Promise<boolean>;
  revokeErc20Allowance: (params: {
    chainId: number;
    tokenAddress: string;
    spenderAddress: string;
    tokenSymbol: string;
    spenderName: string;
  }) => Promise<string | null>;
  signSiweOwnership: () => Promise<boolean>;
};

const TrencesEvmWalletContext = createContext<TrencesEvmWalletContextValue | null>(null);

export function useTrencesEvmWallet(): TrencesEvmWalletContextValue {
  const ctx = useContext(TrencesEvmWalletContext);
  if (!ctx) {
    throw new Error("useTrencesEvmWallet must be used inside TrencesEvmWalletProvider.");
  }
  return ctx;
}

const CHAIN_HEX: Record<number, { hex: string; name: string; rpc: string; symbol: string; explorer: string }> = {
  1: {
    hex: "0x1",
    name: "Ethereum Mainnet",
    rpc: "https://ethereum-rpc.publicnode.com",
    symbol: "ETH",
    explorer: "https://etherscan.io",
  },
  56: {
    hex: "0x38",
    name: "BNB Smart Chain",
    rpc: "https://bsc-rpc.publicnode.com",
    symbol: "BNB",
    explorer: "https://bscscan.com",
  },
  8453: {
    hex: "0x2105",
    name: "Base Mainnet",
    rpc: "https://mainnet.base.org",
    symbol: "ETH",
    explorer: "https://basescan.org",
  },
};

function pad32Hex(addr: string): string {
  return addr.toLowerCase().replace(/^0x/, "").padStart(64, "0");
}

export function TrencesEvmWalletProvider({ children }: { children: ReactNode }) {
  const [detectedEvmWallets, setDetectedEvmWallets] = useState<DetectedEvmWallet[]>([]);
  const [evmAddress, setEvmAddress] = useState<string | null>(null);
  const [evmWalletName, setEvmWalletName] = useState<string | null>(null);
  const [evmChainId, setEvmChainId] = useState<number | null>(null);
  const [connectingEvm, setConnectingEvm] = useState(false);

  const providersRef = useRef<Map<string, { name: string; provider: Eip1193Provider }>>(new Map());
  const activeProviderRef = useRef<Eip1193Provider | null>(null);

  // EIP-6963 standard browser EVM wallet discovery (MetaMask, Rabby, Coinbase, OKX)
  useEffect(() => {
    const syncState = () => {
      const list: DetectedEvmWallet[] = [];
      for (const [id, entry] of providersRef.current.entries()) {
        list.push({ id, name: entry.name });
      }
      const winEth = (window as any)?.ethereum as Eip1193Provider | undefined;
      if (winEth && list.length === 0) {
        providersRef.current.set("injected:ethereum", { name: "Injected EVM Wallet", provider: winEth });
        list.push({ id: "injected:ethereum", name: "Injected EVM Wallet" });
      }
      setDetectedEvmWallets(list);
    };

    const onAnnounce = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as {
        info?: { uuid?: string; name?: string };
        provider?: Eip1193Provider;
      };
      if (detail?.info?.uuid && detail?.provider) {
        providersRef.current.set(detail.info.uuid, {
          name: detail.info.name ?? "EVM Wallet",
          provider: detail.provider,
        });
        syncState();
      }
    };

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    syncState();

    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
    };
  }, []);

  const connectEvmWallet = useCallback(async (id?: string) => {
    setConnectingEvm(true);
    try {
      let chosen = id ? providersRef.current.get(id) : undefined;
      if (!chosen) {
        chosen = providersRef.current.values().next().value;
      }
      if (!chosen) {
        toast.error("Belum ada ekstensi dompet EVM (MetaMask / Rabby / Coinbase) terdeteksi di browser.");
        return;
      }
      const accounts = (await chosen.provider.request({ method: "eth_requestAccounts" })) as string[];
      const addr = Array.isArray(accounts) ? accounts[0] : null;
      if (!addr) {
        toast.error("Wallet EVM tidak mengembalikan alamat 0x.");
        return;
      }
      const chainHex = (await chosen.provider.request({ method: "eth_chainId" })) as string;
      activeProviderRef.current = chosen.provider;
      setEvmAddress(addr);
      setEvmWalletName(chosen.name);
      setEvmChainId(chainHex ? parseInt(chainHex, 16) : null);
      toast.success(`Wallet EVM ${chosen.name} terhubung (${shortAddr(addr, 6, 4)}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Koneksi wallet EVM dibatalkan.");
    } finally {
      setConnectingEvm(false);
    }
  }, []);

  const disconnectEvmWallet = useCallback(() => {
    activeProviderRef.current = null;
    setEvmAddress(null);
    setEvmWalletName(null);
    setEvmChainId(null);
  }, []);

  const switchEvmChain = useCallback(async (chainId: number): Promise<boolean> => {
    const provider = activeProviderRef.current;
    const cfg = CHAIN_HEX[chainId];
    if (!provider || !cfg) return false;
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: cfg.hex }],
      });
      setEvmChainId(chainId);
      return true;
    } catch (err: any) {
      if (err?.code === 4902) {
        try {
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: cfg.hex,
                chainName: cfg.name,
                rpcUrls: [cfg.rpc],
                nativeCurrency: { name: cfg.symbol, symbol: cfg.symbol, decimals: 18 },
                blockExplorerUrls: [cfg.explorer],
              },
            ],
          });
          setEvmChainId(chainId);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }, []);

  const revokeErc20Allowance = useCallback(
    async (params: {
      chainId: number;
      tokenAddress: string;
      spenderAddress: string;
      tokenSymbol: string;
      spenderName: string;
    }): Promise<string | null> => {
      const provider = activeProviderRef.current;
      if (!provider || !evmAddress) {
        toast.error("Hubungkan MetaMask / Rabby terlebih dahulu untuk mencabut allowance.");
        return null;
      }
      if (evmChainId !== params.chainId) {
        const switched = await switchEvmChain(params.chainId);
        if (!switched) {
          toast.error("Gagal berpindah jaringan EVM sebelum mengirim transaksi revoke.");
          return null;
        }
      }
      // approve(address spender, uint256 0) -> selector 0x095ea7b3
      const calldata = `0x095ea7b3${pad32Hex(params.spenderAddress)}${"0".repeat(64)}`;
      try {
        const txHash = (await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: evmAddress,
              to: params.tokenAddress,
              data: calldata,
            },
          ],
        })) as string;
        toast.success(`Transaksi Revoke ${params.tokenSymbol} (${params.spenderName}) dikirim: ${shortAddr(txHash, 6, 4)}.`);
        return txHash;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Transaksi revoke dibatalkan di wallet EVM.");
        return null;
      }
    },
    [evmAddress, evmChainId, switchEvmChain],
  );

  const signSiweOwnership = useCallback(async (): Promise<boolean> => {
    const provider = activeProviderRef.current;
    if (!provider || !evmAddress) {
      toast.error("Hubungkan wallet EVM terlebih dahulu.");
      return false;
    }
    const msg = [
      "trences-system.ebrystore.my.id meminta bukti kepemilikan alamat EVM Anda (SIWE Non-Custodial).",
      `Address: ${evmAddress}`,
      `Issued At: ${new Date().toISOString()}`,
    ].join("\n");
    try {
      await provider.request({
        method: "personal_sign",
        params: [msg, evmAddress],
      });
      toast.success("Bukti tanda tangan SIWE EVM selesai.");
      return true;
    } catch {
      toast.error("Tanda tangan SIWE dibatalkan.");
      return false;
    }
  }, [evmAddress]);

  const value = useMemo<TrencesEvmWalletContextValue>(
    () => ({
      detectedEvmWallets,
      evmAddress,
      evmWalletName,
      evmChainId,
      connectingEvm,
      connectEvmWallet,
      disconnectEvmWallet,
      switchEvmChain,
      revokeErc20Allowance,
      signSiweOwnership,
    }),
    [
      detectedEvmWallets,
      evmAddress,
      evmWalletName,
      evmChainId,
      connectingEvm,
      connectEvmWallet,
      disconnectEvmWallet,
      switchEvmChain,
      revokeErc20Allowance,
      signSiweOwnership,
    ],
  );

  return <TrencesEvmWalletContext.Provider value={value}>{children}</TrencesEvmWalletContext.Provider>;
}
