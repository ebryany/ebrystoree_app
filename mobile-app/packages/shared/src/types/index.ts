import type { ChatAttachmentDTO } from "../schemas";

export interface ApiSuccess<T, M = Record<string, unknown>> {
  ok: true;
  data: T;
  meta?: M;
}

export interface ApiFailure {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type ApiResponse<T, M = Record<string, unknown>> = ApiSuccess<T, M> | ApiFailure;

export interface UserBootstrapDTO {
  user: {
    id: string;
    email: string | null;
    fullName: string;
    phone?: string | null;
    avatarUrl: string | null;
    handle: string | null;
    emailNotificationsEnabled?: boolean;
    whatsappNotificationsEnabled?: boolean;
  };
  wallet: {
    creditBalance: number;
  };
  store: {
    id: string;
    name: string;
    slug: string;
    status: "pending" | "active" | "suspended" | "rejected";
    logoUrl: string | null;
    resellerEnabled: boolean;
    verificationNote?: string | null;
    suspendedReason?: string | null;
    createdAt?: string | null;
  } | null;
  badges: {
    unreadNotifications: number;
    unreadBuyerChats: number;
    unreadSellerChats: number;
    pendingBuyerOrders: number;
    pendingSellerOrders: number;
  };
  summary?: {
    awaitingPayment: number;
    activeOrders: number;
    entitlements: number;
  };
  social?: {
    followersCount: number;
    followingCount: number;
    bio: string | null;
    verificationTier: string | null;
  };
}

export interface ProductVariantDTO {
  id: string;
  name: string;
  price: number;
  discountPrice: number | null;
  sortOrder: number;
}

export interface ProductCardDTO {
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  thumbnailUrl: string | null;
  deliveryMode: "file" | "code" | "unique" | "shared" | string;
  stockCount: number | null;
  /** null = bukan produk supplier LHIE; true = siap dipesan; false = supplier belum siap */
  supplierAvailable?: boolean | null;
  /** Stok live supplier saat supplierAvailable === true */
  supplierStock?: number | null;
  codeKind?: string | null;
  isResellerProduct?: boolean;
  ratingAvg: number;
  soldCount: number;
  storeName: string;
  storeSlug: string | null;
  storeLogoUrl?: string | null;
  isOfficial?: boolean;
}

export interface CatalogStoreSummaryDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  logoUrl: string | null;
  productCount: number;
}

export interface ServiceCardDTO {
  id: string;
  name: string;
  price: number;
  durationDays: number | null;
  revisionLimit: number | null;
  thumbnailUrl: string | null;
  storeId?: string | null;
  storeName: string;
  storeSlug: string | null;
  storeLogoUrl?: string | null;
  categoryName?: string | null;
  isOfficial?: boolean;
}

export interface OrderSummaryDTO {
  id: string;
  orderNumber: string;
  orderType: string;
  status: string;
  paymentStatus: string | null;
  totalAmount: number;
  title: string;
  createdAt: string;
}

export interface EntitlementDTO {
  id: string;
  orderId: string;
  productName: string;
  productSlug: string | null;
  thumbnailUrl: string | null;
  deliveryMode: string;
  downloadCount: number;
  downloadLimit: number | null;
  revokedAt: string | null;
}

export interface ChatThreadSummaryDTO {
  id: string;
  subject: string;
  status: "open" | "answered" | "closed";
  partnerName: string;
  partnerAvatarUrl: string | null;
  lastMessageBody: string | null;
  lastMessageRole: string | null;
  lastMessageAt: string;
  lastMessageMine: boolean;
  lastMessageRead: boolean;
  unreadCount: number;
  productId: string | null;
  serviceId: string | null;
}

export interface ChatMessageDTO {
  id: string;
  inquiryId: string;
  senderId: string;
  senderRole: "customer" | "seller" | "staff";
  body: string;
  attachment: ChatAttachmentDTO | null;
  replyToId: string | null;
  reactions: Record<string, string[]>;
  isSystem: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface QrisInvoiceDTO {
  paymentId: string;
  paymentNumber: string;
  provider: string;
  method?: string;
  status: string;
  amount: number;
  fee: number;
  uniqueCode: number;
  total: number;
  qrImageUrl: string | null;
  qrString: string | null;
  payUrl: string | null;
  expiredAt: string | null;
  isSandbox?: boolean;
  reuploadCount?: number;
}

export interface ManualPaymentAccountDTO {
  method: string;
  number: string;
  holder: string;
  active: boolean;
  reuploadLimit: number;
  instruction: string;
}

export interface PaymentMethodsDTO {
  qris: boolean;
  digitalpedia: boolean;
  digitalpediaTopup: boolean;
  sennpayy: boolean;
  sennpayyTopup: boolean;
  manual: boolean;
  manualAccount: ManualPaymentAccountDTO;
  manualTopupMethods: TopupMethodDTO[];
}

export interface TopupMethodDTO {
  id: string;
  name: string;
  type: string;
  accountNumber: string;
  accountName: string;
  instructions: string | null;
}

export interface PendingTopupDTO {
  id: string;
  topupNumber: string;
  provider: string;
  amount: number;
  status: string;
  expiresAt: string | null;
  proofSubmitted: boolean;
  method: TopupMethodDTO | null;
  qris: {
    qrImageUrl: string | null;
    payUrl: string | null;
    total: number;
    fee: number;
    uniqueCode?: number;
    isSandbox?: boolean;
    reference?: string | null;
  } | null;
}

export interface TerasMediaDTO {
  url: string;
  alt: string;
}

export interface TerasBountyDTO {
  title: string;
  budgetMin: number;
  budgetMax: number;
  category: string;
  deadlineDays: number | null;
}

export interface TerasNoteDTO {
  id: string;
  userId: string;
  body: string;
  mood: string | null;
  authorName: string;
  authorHandle: string | null;
  authorAvatarUrl: string | null;
  isMine?: boolean;
  createdAt: string;
  expiresAt?: string;
}

export interface SuggestedCreatorDTO {
  id: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  isVerified: boolean;
  followedByMe: boolean;
  storeSlug: string | null;
  storeName: string | null;
}

export interface TerasReplyPreviewAuthorDTO {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface TerasPostDTO {
  id: string;
  parentId?: string | null;
  authorId: string;
  authorName: string;
  authorHandle: string | null;
  authorAvatarUrl: string | null;
  authorStoreSlug?: string | null;
  authorStoreName?: string | null;
  isVerified: boolean;
  verificationTier?: string | null;
  customBadges?: string[];
  isPinned?: boolean;
  isOfficialNotice?: boolean;
  followedByMe?: boolean;
  postKind?: "thread" | "reel";
  body: string;
  media?: TerasMediaDTO[];
  hashtags?: string[];
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  videoDurationSec?: number | null;
  viewsCount?: number;
  bounty?: TerasBountyDTO | null;
  likesCount: number;
  repliesCount: number;
  repostsCount?: number;
  likedByMe: boolean;
  bookmarkedByMe: boolean;
  repostedByMe?: boolean;
  replyPreviewAuthors?: TerasReplyPreviewAuthorDTO[];
  attachedProduct: ProductCardDTO | null;
  attachedService?: ServiceCardDTO | null;
  createdAt: string;
}

export interface TerasProfileDTO {
  profile: {
    userId: string;
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
    bio: string;
    isVerified: boolean;
    followersCount: number;
    followingCount: number;
    followedByMe: boolean;
    isMe: boolean;
    storeSlug: string | null;
    storeName: string | null;
  };
  threads: TerasPostDTO[];
  replies: TerasPostDTO[];
  reels: TerasPostDTO[];
  bookmarks: TerasPostDTO[];
  products: ProductCardDTO[];
  services: ServiceCardDTO[];
}

export interface SellerOverviewDTO {
  store: {
    id: string;
    name: string;
    slug: string;
    description?: string;
    status: string;
    logoUrl: string | null;
    resellerEnabled: boolean;
  };
  vault: {
    availableBalance: number;
    heldBalance: number;
    refundedTotal: number;
    releasedRevenue: number;
    soldCount: number;
  };
  catalog: {
    activeProducts: number;
    totalProducts: number;
    pendingModeration?: number;
    outOfStock: number;
    lowStock: number;
  };
  reputation: {
    averageRating: number;
    reviewCount: number;
  };
  queue: {
    needDelivery: number;
    activeServiceOrders: number;
    unreadChats: number;
    lowStockAlerts: number;
    refundActive: number;
    awaitingReceipt: number;
  };
  trend: Array<{ date: string; total: number }>;
  recentOrders?: Array<{
    id: string;
    orderNumber: string;
    title: string;
    status: string;
    totalAmount: number;
    buyerName: string;
    orderType: string;
    createdAt: string;
  }>;
}

export interface WithdrawalPolicyDTO {
  minAmount: number;
  feePercent: number;
  feeFlatAmount: number;
  availableBalance: number;
  bankAccount: {
    bankName: string;
    accountMasked: string;
    accountHolderName: string;
  } | null;
}

export type NotificationCategoryDTO = "social" | "transaction" | "chat" | "system";
export type NotificationIconKindDTO =
  | "like"
  | "reply"
  | "follow"
  | "repost"
  | "mention"
  | "chat"
  | "order"
  | "payment"
  | "wallet"
  | "store"
  | "moderation"
  | "info";

export interface NotificationItemDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  actorName?: string | null;
  actorAvatarUrl?: string | null;
  category?: NotificationCategoryDTO;
  iconKind?: NotificationIconKindDTO;
  actionUrl: string | null;
  mobileRoute: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SocialGovernanceFlagsDTO {
  social_enabled: boolean;
  social_read_only: boolean;
  social_posting_enabled: boolean;
  social_reels_upload_enabled: boolean;
  social_autodm_enabled: boolean;
  social_autodm_seller_only: boolean;
  social_freebie_enabled: boolean;
  social_polls_enabled: boolean;
  social_verification_applications_enabled: boolean;
}

export interface AppRuntimeConfigDTO {
  latestVersion: string;
  minVersion: string;
  apkDownloadUrl: string;
  googleWebClientId?: string;
  authChannels?: {
    googleNative: boolean;
    emailOtp: boolean;
    whatsappOtp: boolean;
  };
  socialFlags: SocialGovernanceFlagsDTO;
}

export interface MobileAuthSessionDTO {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  isNewUser?: boolean;
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
    phone: string | null;
  };
}

export interface RegisterOtpChallengeDTO {
  challengeId: string;
  channel: "email" | "whatsapp";
  maskedDestination: string;
  expiresInSec: number;
  resendCooldownSec: number;
}
