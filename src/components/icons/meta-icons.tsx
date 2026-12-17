import type { ComponentProps } from "react";
import {
  AddressBook,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ArrowsClockwise,
  Bell,
  BookmarkSimple,
  Briefcase,
  CaretDown,
  CaretRight,
  ChatCircle,
  Check,
  CheckCircle,
  ClipboardText,
  ClockCounterClockwise,
  Coins,
  Compass,
  Copy,
  DeviceMobile,
  DownloadSimple,
  Eye,
  EyeSlash,
  FilmReel,
  GearSix,
  Hash,
  Heart,
  House,
  Info,
  Layout,
  Lightning,
  List,
  MagnifyingGlass,
  Moon,
  NotePencil,
  Package,
  PaperPlaneTilt,
  Plus,
  Question,
  Receipt,
  Repeat,
  SealCheck,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SignOut,
  SquaresFour,
  Storefront,
  Sun,
  Tag,
  UserCircle,
  Users,
  Wallet,
  WarningCircle,
  X,
  type IconWeight,
} from "@phosphor-icons/react";

export type MetaIconProps = Omit<ComponentProps<typeof House>, "weight"> & {
  /** Saat aktif/terpilih, ikon otomatis beralih dari outline lembut ke solid fill ala Meta (Threads/IG). */
  active?: boolean;
  weight?: IconWeight;
};

function resolveWeight(active?: boolean, weight?: IconWeight): IconWeight {
  if (weight) return weight;
  return active ? "fill" : "regular";
}

export function MetaHomeIcon({ active, weight, ...props }: MetaIconProps) {
  return <House weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSearchIcon({ active, weight, ...props }: MetaIconProps) {
  return <MagnifyingGlass weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaReelsIcon({ active, weight, ...props }: MetaIconProps) {
  return <FilmReel weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaShopIcon({ active, weight, ...props }: MetaIconProps) {
  return <ShoppingBag weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCartIcon({ active, weight, ...props }: MetaIconProps) {
  return <ShoppingCart weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaChatIcon({ active, weight, ...props }: MetaIconProps) {
  return <ChatCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBellIcon({ active, weight, ...props }: MetaIconProps) {
  return <Bell weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaHeartIcon({ active, weight, ...props }: MetaIconProps) {
  return <Heart weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBookmarkIcon({ active, weight, ...props }: MetaIconProps) {
  return <BookmarkSimple weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaRepostIcon({ active, weight, ...props }: MetaIconProps) {
  return <Repeat weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaShareIcon({ active, weight, ...props }: MetaIconProps) {
  return <PaperPlaneTilt weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUserIcon({ active, weight, ...props }: MetaIconProps) {
  return <UserCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPlusIcon({ active, weight, ...props }: MetaIconProps) {
  return <Plus weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaComposeIcon({ active, weight, ...props }: MetaIconProps) {
  return <NotePencil weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMenuIcon({ active, weight, ...props }: MetaIconProps) {
  return <List weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCloseIcon({ active, weight, ...props }: MetaIconProps) {
  return <X weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaStoreIcon({ active, weight, ...props }: MetaIconProps) {
  return <Storefront weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaWalletIcon({ active, weight, ...props }: MetaIconProps) {
  return <Wallet weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaReceiptIcon({ active, weight, ...props }: MetaIconProps) {
  return <Receipt weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaDownloadIcon({ active, weight, ...props }: MetaIconProps) {
  return <DownloadSimple weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaSettingsIcon({ active, weight, ...props }: MetaIconProps) {
  return <GearSix weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaHelpIcon({ active, weight, ...props }: MetaIconProps) {
  return <Question weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBriefcaseIcon({ active, weight, ...props }: MetaIconProps) {
  return <Briefcase weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPackageIcon({ active, weight, ...props }: MetaIconProps) {
  return <Package weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMobileIcon({ active, weight, ...props }: MetaIconProps) {
  return <DeviceMobile weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSunIcon({ active, weight, ...props }: MetaIconProps) {
  return <Sun weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMoonIcon({ active, weight, ...props }: MetaIconProps) {
  return <Moon weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSignOutIcon({ active, weight, ...props }: MetaIconProps) {
  return <SignOut weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaArrowUpRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowUpRight weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaArrowRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowRight weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaShieldIcon({ active, weight, ...props }: MetaIconProps) {
  return <ShieldCheck weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCheckCircleIcon({ active, weight, ...props }: MetaIconProps) {
  return <CheckCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaClipboardIcon({ active, weight, ...props }: MetaIconProps) {
  return <ClipboardText weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaGridIcon({ active, weight, ...props }: MetaIconProps) {
  return <SquaresFour weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCompassIcon({ active, weight, ...props }: MetaIconProps) {
  return <Compass weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaLayoutIcon({ active, weight, ...props }: MetaIconProps) {
  return <Layout weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaInstantIcon({ active, weight, ...props }: MetaIconProps) {
  return <Lightning weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaTagIcon({ active, weight, ...props }: MetaIconProps) {
  return <Tag weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUsersIcon({ active, weight, ...props }: MetaIconProps) {
  return <Users weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaHashIcon({ active, weight, ...props }: MetaIconProps) {
  return <Hash weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaRefreshIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowsClockwise weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCopyIcon({ active, weight, ...props }: MetaIconProps) {
  return <Copy weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCheckIcon({ active, weight, ...props }: MetaIconProps) {
  return <Check weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaArrowLeftIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowLeft weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaArrowUpIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowUp weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaChevronRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretRight weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCaretDownIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretDown weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCoinsIcon({ active, weight, ...props }: MetaIconProps) {
  return <Coins weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSealCheckIcon({ active, weight, ...props }: MetaIconProps) {
  return <SealCheck weight={weight ?? (active ? "fill" : "fill")} {...props} />;
}

export function MetaEyeIcon({ active, weight, ...props }: MetaIconProps) {
  return <Eye weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaEyeSlashIcon({ active, weight, ...props }: MetaIconProps) {
  return <EyeSlash weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaClockIcon({ active, weight, ...props }: MetaIconProps) {
  return <ClockCounterClockwise weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaAddressBookIcon({ active, weight, ...props }: MetaIconProps) {
  return <AddressBook weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaInfoIcon({ active, weight, ...props }: MetaIconProps) {
  return <Info weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaWarningIcon({ active, weight, ...props }: MetaIconProps) {
  return <WarningCircle weight={resolveWeight(active, weight)} {...props} />;
}
