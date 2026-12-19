import type { CSSProperties } from "react";

import type { IconProps } from "@/components/icons/ebry/src/create-icon";
import {
  AlertCircleIcon as EbryAlertCircleIcon,
  AlertTriangleIcon as EbryAlertTriangleIcon,
  ArrowDownLeftIcon as EbryArrowDownLeftIcon,
  ArrowLeftIcon as EbryArrowLeftIcon,
  ArrowRightIcon as EbryArrowRightIcon,
  ArrowUpIcon as EbryArrowUpIcon,
  ArrowUpRightIcon as EbryArrowUpRightIcon,
  ArrowsLeftRightIcon as EbryArrowsLeftRightIcon,
  AtSignIcon as EbryAtSignIcon,
  BadgeCheckIcon as EbryBadgeCheckIcon,
  BanIcon as EbryBanIcon,
  BanknoteIcon as EbryBanknoteIcon,
  BarChartIcon as EbryBarChartIcon,
  BellIcon as EbryBellIcon,
  BellOffIcon as EbryBellOffIcon,
  BookOpenIcon as EbryBookOpenIcon,
  BookmarkIcon as EbryBookmarkIcon,
  BriefcaseIcon as EbryBriefcaseIcon,
  CalendarIcon as EbryCalendarIcon,
  CameraIcon as EbryCameraIcon,
  ChatDotsIcon as EbryChatDotsIcon,
  ChatIcon as EbryChatIcon,
  ChatTextIcon as EbryChatTextIcon,
  ChatsIcon as EbryChatsIcon,
  CheckCheckIcon as EbryCheckCheckIcon,
  CheckCircleIcon as EbryCheckCircleIcon,
  CheckIcon as EbryCheckIcon,
  ChevronDownIcon as EbryChevronDownIcon,
  ChevronLeftIcon as EbryChevronLeftIcon,
  ChevronRightIcon as EbryChevronRightIcon,
  ChevronUpIcon as EbryChevronUpIcon,
  CircleIcon as EbryCircleIcon,
  ClipboardIcon as EbryClipboardIcon,
  ClockIcon as EbryClockIcon,
  CoinsIcon as EbryCoinsIcon,
  CompassIcon as EbryCompassIcon,
  CopyIcon as EbryCopyIcon,
  CreditCardIcon as EbryCreditCardIcon,
  DownloadIcon as EbryDownloadIcon,
  EditIcon as EbryEditIcon,
  EyeIcon as EbryEyeIcon,
  EyeOffIcon as EbryEyeOffIcon,
  FileArchiveIcon as EbryFileArchiveIcon,
  FileTextIcon as EbryFileTextIcon,
  FilmIcon as EbryFilmIcon,
  FlagIcon as EbryFlagIcon,
  FlameIcon as EbryFlameIcon,
  GiftIcon as EbryGiftIcon,
  GlobeIcon as EbryGlobeIcon,
  GraduationCapIcon as EbryGraduationCapIcon,
  HashIcon as EbryHashIcon,
  HeartIcon as EbryHeartIcon,
  HelpCircleIcon as EbryHelpCircleIcon,
  HistoryIcon as EbryHistoryIcon,
  HomeIcon as EbryHomeIcon,
  HourglassIcon as EbryHourglassIcon,
  ImagePlusIcon as EbryImagePlusIcon,
  InfoIcon as EbryInfoIcon,
  KeyIcon as EbryKeyIcon,
  LayoutDashboardIcon as EbryLayoutDashboardIcon,
  LayoutGridIcon as EbryLayoutGridIcon,
  LinkIcon as EbryLinkIcon,
  LoaderIcon as EbryLoaderIcon,
  LockIcon as EbryLockIcon,
  LogOutIcon as EbryLogOutIcon,
  MailIcon as EbryMailIcon,
  MapPinIcon as EbryMapPinIcon,
  MaximizeIcon as EbryMaximizeIcon,
  MegaphoneIcon as EbryMegaphoneIcon,
  MenuIcon as EbryMenuIcon,
  MicIcon as EbryMicIcon,
  MinusIcon as EbryMinusIcon,
  MoonIcon as EbryMoonIcon,
  MoreHorizontalIcon as EbryMoreHorizontalIcon,
  MoreVerticalIcon as EbryMoreVerticalIcon,
  PackageIcon as EbryPackageIcon,
  PanelRightIcon as EbryPanelRightIcon,
  PhoneIcon as EbryPhoneIcon,
  PinIcon as EbryPinIcon,
  PinOffIcon as EbryPinOffIcon,
  PlayIcon as EbryPlayIcon,
  PlusCircleIcon as EbryPlusCircleIcon,
  PlusIcon as EbryPlusIcon,
  QrCodeIcon as EbryQrCodeIcon,
  QuoteIcon as EbryQuoteIcon,
  ReceiptIcon as EbryReceiptIcon,
  RefreshIcon as EbryRefreshIcon,
  RepeatIcon as EbryRepeatIcon,
  ReplyIcon as EbryReplyIcon,
  RotateCcwIcon as EbryRotateCcwIcon,
  SearchIcon as EbrySearchIcon,
  SendIcon as EbrySendIcon,
  SettingsIcon as EbrySettingsIcon,
  ShieldAlertIcon as EbryShieldAlertIcon,
  ShieldCheckIcon as EbryShieldCheckIcon,
  ShieldOffIcon as EbryShieldOffIcon,
  ShoppingBagIcon as EbryShoppingBagIcon,
  ShoppingCartIcon as EbryShoppingCartIcon,
  SlidersIcon as EbrySlidersIcon,
  SmartphoneIcon as EbrySmartphoneIcon,
  SmileIcon as EbrySmileIcon,
  StarIcon as EbryStarIcon,
  StoreIcon as EbryStoreIcon,
  SunIcon as EbrySunIcon,
  TagIcon as EbryTagIcon,
  TicketIcon as EbryTicketIcon,
  TrashIcon as EbryTrashIcon,
  TrendingUpIcon as EbryTrendingUpIcon,
  TypeIcon as EbryTypeIcon,
  UnlockIcon as EbryUnlockIcon,
  UserCheckIcon as EbryUserCheckIcon,
  UserIcon as EbryUserIcon,
  UserMinusIcon as EbryUserMinusIcon,
  UserPlusIcon as EbryUserPlusIcon,
  UsersIcon as EbryUsersIcon,
  VolumeIcon as EbryVolumeIcon,
  VolumeOffIcon as EbryVolumeOffIcon,
  WalletIcon as EbryWalletIcon,
  WifiIcon as EbryWifiIcon,
  WifiOffIcon as EbryWifiOffIcon,
  WrenchIcon as EbryWrenchIcon,
  XIcon as EbryXIcon,
  ZapIcon as EbryZapIcon,
} from "@/components/icons/ebry/src";

export type MetaIconProps = IconProps & {
  /** Saat aktif/terpilih, bagian body ikon duotone dipertegas (solid) agar status terpilih jelas tanpa mengubah warna. */
  active?: boolean;
  /** Dipertahankan demi kompatibilitas pemanggil lama; tidak dipakai oleh Precision Duotone. */
  weight?: string;
};

export type MetaIconComponent = (props: MetaIconProps) => React.JSX.Element;

const ACTIVE_STYLE = { "--ebry-ic-body-opacity": 0.62 } as CSSProperties;

function activeStyle(active: boolean | undefined, style: CSSProperties | undefined) {
  return active ? { ...ACTIVE_STYLE, ...style } : style;
}

export function MetaArrowDownLeftIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowDownLeftIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaArrowLeftIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowLeftIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaArrowRightIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowRightIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaArrowUpIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowUpIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaArrowUpRightIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowUpRightIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaArrowsLeftRightIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryArrowsLeftRightIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaAtSignIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryAtSignIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBanIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBanIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBanknoteIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBanknoteIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBellIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBellIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBellSlashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBellOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBinocularsIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryEyeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBookOpenIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBookOpenIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBookmarkIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBookmarkIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaBriefcaseIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBriefcaseIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCalendarIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCalendarIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCameraIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCameraIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCaretDownIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChevronDownIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCaretUpIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChevronUpIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCartIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryShoppingCartIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChartBarIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBarChartIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChatDotsIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChatDotsIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChatIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChatIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChatTextIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChatTextIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChatsCircleIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChatsIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCheckCircleIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCheckCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCheckIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCheckIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChecksIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCheckCheckIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChevronLeftIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChevronLeftIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaChevronRightIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryChevronRightIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCircleIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaClipboardIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryClipboardIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaClockIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHistoryIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCloseIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryXIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCoinsIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCoinsIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCompassIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCompassIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaComposeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryEditIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCopyIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCopyIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaCreditCardIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryCreditCardIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaDotsThreeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMoreHorizontalIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaDotsThreeVerticalIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMoreVerticalIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaDownloadIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryDownloadIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaEyeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryEyeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaEyeSlashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryEyeOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaFileArchiveIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryFileArchiveIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaFileTextIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryFileTextIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaFlagIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryFlagIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaFlameIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryFlameIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaGiftIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryGiftIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaGlobeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryGlobeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaGraduationCapIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryGraduationCapIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaGridIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLayoutGridIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaHashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHashIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaHeartIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHeartIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaHelpIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHelpCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaHomeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHomeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaHourglassIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHourglassIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaImagePlusIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryImagePlusIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaInfoIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryInfoIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaInstantIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryZapIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaKeyIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryKeyIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaLayoutIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLayoutDashboardIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaLifebuoyIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryHelpCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaLinkIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLinkIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaLockIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLockIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaLockOpenIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUnlockIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMailIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMailIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMapPinIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMapPinIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMaximizeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMaximizeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMegaphoneIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMegaphoneIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMenuIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMenuIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMicIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMicIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMinusIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMinusIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMobileIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySmartphoneIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaMoonIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryMoonIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPackageIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPackageIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPanelRightIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPanelRightIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPencilIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryEditIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPhoneIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPhoneIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPinIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPinIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPinSlashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPinOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPlayIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPlayIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPlusCircleIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPlusCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaPlusIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryPlusIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaQrCodeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryQrCodeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaQuotesIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryQuoteIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaReceiptIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryReceiptIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaReelsIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryFilmIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaRefreshIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryRefreshIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaReplyIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryReplyIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaRepostIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryRepeatIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSealCheckIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryBadgeCheckIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSearchIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySearchIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSendIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySendIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSettingsIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySettingsIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaShareIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySendIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaShieldIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryShieldCheckIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaShieldSlashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryShieldOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaShieldWarningIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryShieldAlertIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaShopIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryShoppingBagIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSignOutIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLogOutIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSlidersIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySlidersIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSmileyIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySmileIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSpinnerIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryLoaderIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaStarIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryStarIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaStoreIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryStoreIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaSunIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbrySunIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTagIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryTagIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTextAaIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryTypeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTicketIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryTicketIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTimeIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryClockIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTrashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryTrashIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaTrendUpIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryTrendingUpIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUndoIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryRotateCcwIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUserCheckIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUserCheckIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUserIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUserIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUserMinusIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUserMinusIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUserPlusIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUserPlusIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaUsersIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryUsersIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaVolumeOffIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryVolumeOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaVolumeOnIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryVolumeIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWalletIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryWalletIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWarningIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryAlertCircleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWarningTriangleIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryAlertTriangleIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWifiIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryWifiIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWifiSlashIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryWifiOffIcon style={activeStyle(active, style)} {...props} />;
}

export function MetaWrenchIcon({ active, weight: _weight, style, ...props }: MetaIconProps) {
  return <EbryWrenchIcon style={activeStyle(active, style)} {...props} />;
}
