import type { ComponentProps } from "react";
import {
  AddressBook,
  Archive,
  ArrowBendUpLeft,
  ArrowCounterClockwise,
  ArrowDownLeft,
  ArrowFatUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ArrowsClockwise,
  ArrowsLeftRight,
  ArrowsOutSimple,
  At,
  Bell,
  BellSlash,
  Binoculars,
  BookOpen,
  BookmarkSimple,
  Briefcase,
  CalendarBlank,
  Camera,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  ChartBar,
  ChatCircle,
  ChatCircleDots,
  ChatText,
  ChatsCircle,
  Check,
  CheckCircle,
  Checks,
  Circle,
  ClipboardText,
  Clock,
  ClockCounterClockwise,
  Coins,
  Compass,
  Copy,
  CreditCard,
  DeviceMobile,
  DotsThree,
  DotsThreeVertical,
  DownloadSimple,
  EnvelopeSimple,
  Eye,
  EyeSlash,
  FileArchive,
  FileText,
  FilmReel,
  Flag,
  Flame,
  GearSix,
  Gift,
  Globe,
  GraduationCap,
  Hash,
  Heart,
  HourglassLow,
  House,
  Images,
  Info,
  Key,
  Layout,
  Lifebuoy,
  Lightning,
  LinkSimple,
  List,
  LockSimple,
  LockSimpleOpen,
  MagnifyingGlass,
  MapPin,
  Megaphone,
  Microphone,
  Minus,
  Money,
  Moon,
  NotePencil,
  Package,
  PaperPlaneRight,
  PaperPlaneTilt,
  Paperclip,
  PencilSimple,
  Phone,
  Play,
  Plus,
  PlusCircle,
  Prohibit,
  PushPin,
  PushPinSlash,
  QrCode,
  Question,
  Quotes,
  Receipt,
  Repeat,
  SealCheck,
  ShieldCheck,
  ShieldSlash,
  ShieldWarning,
  ShoppingBag,
  ShoppingCart,
  SidebarSimple,
  SignOut,
  SlidersHorizontal,
  Smiley,
  SpeakerHigh,
  SpeakerSlash,
  SpinnerGap,
  SquaresFour,
  Star,
  Storefront,
  Sun,
  Tag,
  TextAa,
  Ticket,
  Trash,
  TrendUp,
  UserCheck,
  UserCircle,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  Warning,
  WarningCircle,
  WifiHigh,
  WifiSlash,
  Wrench,
  X,
  type IconWeight,
} from "@phosphor-icons/react";

export type MetaIconProps = Omit<ComponentProps<typeof House>, "weight"> & {
  /** Saat aktif/terpilih, ikon otomatis beralih dari outline lembut ke solid fill ala Meta (Threads/IG/WA). */
  active?: boolean;
  weight?: IconWeight;
};

export type MetaIconComponent = (props: MetaIconProps) => React.JSX.Element;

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

export function MetaChatsCircleIcon({ active, weight, ...props }: MetaIconProps) {
  return <ChatsCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaChatDotsIcon({ active, weight, ...props }: MetaIconProps) {
  return <ChatCircleDots weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaChatTextIcon({ active, weight, ...props }: MetaIconProps) {
  return <ChatText weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBellIcon({ active, weight, ...props }: MetaIconProps) {
  return <Bell weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBellSlashIcon({ active, weight, ...props }: MetaIconProps) {
  return <BellSlash weight={resolveWeight(active, weight)} {...props} />;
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

export function MetaSendIcon({ active, weight, ...props }: MetaIconProps) {
  return <PaperPlaneRight weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUserIcon({ active, weight, ...props }: MetaIconProps) {
  return <UserCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUserPlusIcon({ active, weight, ...props }: MetaIconProps) {
  return <UserPlus weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUserCheckIcon({ active, weight, ...props }: MetaIconProps) {
  return <UserCheck weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaUserMinusIcon({ active, weight, ...props }: MetaIconProps) {
  return <UserMinus weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPlusIcon({ active, weight, ...props }: MetaIconProps) {
  return <Plus weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaMinusIcon({ active, weight, ...props }: MetaIconProps) {
  return <Minus weight={weight ?? (active ? "bold" : "regular")} {...props} />;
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

export function MetaLifebuoyIcon({ active, weight, ...props }: MetaIconProps) {
  return <Lifebuoy weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBookOpenIcon({ active, weight, ...props }: MetaIconProps) {
  return <BookOpen weight={resolveWeight(active, weight)} {...props} />;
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

export function MetaShieldSlashIcon({ active, weight, ...props }: MetaIconProps) {
  return <ShieldSlash weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaShieldWarningIcon({ active, weight, ...props }: MetaIconProps) {
  return <ShieldWarning weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCheckCircleIcon({ active, weight, ...props }: MetaIconProps) {
  return <CheckCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaChecksIcon({ active, weight, ...props }: MetaIconProps) {
  return <Checks weight={weight ?? (active ? "bold" : "regular")} {...props} />;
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

export function MetaAtSignIcon({ active, weight, ...props }: MetaIconProps) {
  return <At weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaRefreshIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowsClockwise weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaUndoIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowCounterClockwise weight={weight ?? (active ? "bold" : "regular")} {...props} />;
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

export function MetaChevronLeftIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretLeft weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaChevronRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretRight weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCaretUpIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretUp weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCaretDownIcon({ active, weight, ...props }: MetaIconProps) {
  return <CaretDown weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaCoinsIcon({ active, weight, ...props }: MetaIconProps) {
  return <Coins weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCreditCardIcon({ active, weight, ...props }: MetaIconProps) {
  return <CreditCard weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaBanknoteIcon({ active, weight, ...props }: MetaIconProps) {
  return <Money weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaQrCodeIcon({ active, weight, ...props }: MetaIconProps) {
  return <QrCode weight={weight ?? (active ? "bold" : "regular")} {...props} />;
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

export function MetaTimeIcon({ active, weight, ...props }: MetaIconProps) {
  return <Clock weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCalendarIcon({ active, weight, ...props }: MetaIconProps) {
  return <CalendarBlank weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaHourglassIcon({ active, weight, ...props }: MetaIconProps) {
  return <HourglassLow weight={resolveWeight(active, weight)} {...props} />;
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

export function MetaWarningTriangleIcon({ active, weight, ...props }: MetaIconProps) {
  return <Warning weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaFlameIcon({ active, weight, ...props }: MetaIconProps) {
  return <Flame weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaHypeArrowIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowFatUp weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaImagePlusIcon({ active, weight, ...props }: MetaIconProps) {
  return <Images weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCameraIcon({ active, weight, ...props }: MetaIconProps) {
  return <Camera weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaTextAaIcon({ active, weight, ...props }: MetaIconProps) {
  return <TextAa weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaPlayIcon({ active, weight, ...props }: MetaIconProps) {
  return <Play weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaChartBarIcon({ active, weight, ...props }: MetaIconProps) {
  return <ChartBar weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaQuotesIcon({ active, weight, ...props }: MetaIconProps) {
  return <Quotes weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaTicketIcon({ active, weight, ...props }: MetaIconProps) {
  return <Ticket weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSlidersIcon({ active, weight, ...props }: MetaIconProps) {
  return <SlidersHorizontal weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaGiftIcon({ active, weight, ...props }: MetaIconProps) {
  return <Gift weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaGlobeIcon({ active, weight, ...props }: MetaIconProps) {
  return <Globe weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSmileyIcon({ active, weight, ...props }: MetaIconProps) {
  return <Smiley weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaDotsThreeIcon({ active, weight, ...props }: MetaIconProps) {
  return <DotsThree weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaDotsThreeVerticalIcon({ active, weight, ...props }: MetaIconProps) {
  return <DotsThreeVertical weight={weight ?? (active ? "bold" : "bold")} {...props} />;
}

export function MetaPinIcon({ active, weight, ...props }: MetaIconProps) {
  return <PushPin weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPinSlashIcon({ active, weight, ...props }: MetaIconProps) {
  return <PushPinSlash weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaFlagIcon({ active, weight, ...props }: MetaIconProps) {
  return <Flag weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaTrashIcon({ active, weight, ...props }: MetaIconProps) {
  return <Trash weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPencilIcon({ active, weight, ...props }: MetaIconProps) {
  return <PencilSimple weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaLockIcon({ active, weight, ...props }: MetaIconProps) {
  return <LockSimple weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaLockOpenIcon({ active, weight, ...props }: MetaIconProps) {
  return <LockSimpleOpen weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaKeyIcon({ active, weight, ...props }: MetaIconProps) {
  return <Key weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaLinkIcon({ active, weight, ...props }: MetaIconProps) {
  return <LinkSimple weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaMailIcon({ active, weight, ...props }: MetaIconProps) {
  return <EnvelopeSimple weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPhoneIcon({ active, weight, ...props }: MetaIconProps) {
  return <Phone weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMapPinIcon({ active, weight, ...props }: MetaIconProps) {
  return <MapPin weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMicIcon({ active, weight, ...props }: MetaIconProps) {
  return <Microphone weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPaperclipIcon({ active, weight, ...props }: MetaIconProps) {
  return <Paperclip weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaFileTextIcon({ active, weight, ...props }: MetaIconProps) {
  return <FileText weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaFileArchiveIcon({ active, weight, ...props }: MetaIconProps) {
  return <FileArchive weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaReplyIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowBendUpLeft weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaBanIcon({ active, weight, ...props }: MetaIconProps) {
  return <Prohibit weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaWifiIcon({ active, weight, ...props }: MetaIconProps) {
  return <WifiHigh weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaWifiSlashIcon({ active, weight, ...props }: MetaIconProps) {
  return <WifiSlash weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaVolumeOnIcon({ active, weight, ...props }: MetaIconProps) {
  return <SpeakerHigh weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaVolumeOffIcon({ active, weight, ...props }: MetaIconProps) {
  return <SpeakerSlash weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMegaphoneIcon({ active, weight, ...props }: MetaIconProps) {
  return <Megaphone weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaWrenchIcon({ active, weight, ...props }: MetaIconProps) {
  return <Wrench weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaGraduationCapIcon({ active, weight, ...props }: MetaIconProps) {
  return <GraduationCap weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaPanelRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <SidebarSimple weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaMaximizeIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowsOutSimple weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaBinocularsIcon({ active, weight, ...props }: MetaIconProps) {
  return <Binoculars weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaSpinnerIcon({ className, ...props }: MetaIconProps) {
  return <SpinnerGap weight="bold" className={className} {...props} />;
}

export function MetaArrowsLeftRightIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowsLeftRight weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaTrendUpIcon({ active, weight, ...props }: MetaIconProps) {
  return <TrendUp weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaStarIcon({ active, weight, ...props }: MetaIconProps) {
  return <Star weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaArrowDownLeftIcon({ active, weight, ...props }: MetaIconProps) {
  return <ArrowDownLeft weight={weight ?? (active ? "bold" : "regular")} {...props} />;
}

export function MetaPlusCircleIcon({ active, weight, ...props }: MetaIconProps) {
  return <PlusCircle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaCircleIcon({ active, weight, ...props }: MetaIconProps) {
  return <Circle weight={resolveWeight(active, weight)} {...props} />;
}

export function MetaArchiveIcon({ active, weight, ...props }: MetaIconProps) {
  return <Archive weight={resolveWeight(active, weight)} {...props} />;
}
