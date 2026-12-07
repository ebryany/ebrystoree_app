import type { ChatAttachmentDTO } from "../schemas/index.js";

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
    avatarUrl: string | null;
    handle: string | null;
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
  } | null;
  badges: {
    unreadNotifications: number;
    unreadBuyerChats: number;
    unreadSellerChats: number;
    pendingBuyerOrders: number;
    pendingSellerOrders: number;
  };
}

export interface ProductCardDTO {
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  thumbnailUrl: string | null;
  deliveryMode: "file" | "code" | "unique" | string;
  stockCount: number | null;
  ratingAvg: number;
  soldCount: number;
  storeName: string;
  storeSlug: string | null;
}

export interface ServiceCardDTO {
  id: string;
  name: string;
  price: number;
  durationDays: number | null;
  revisionLimit: number | null;
  thumbnailUrl: string | null;
  storeName: string;
  storeSlug: string | null;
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
  status: string;
  amount: number;
  fee: number;
  uniqueCode: number;
  total: number;
  qrImageUrl: string | null;
  qrString: string | null;
  payUrl: string | null;
  expiredAt: string | null;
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
  } | null;
}

export interface TerasPostDTO {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string | null;
  authorAvatarUrl: string | null;
  isVerified: boolean;
  body: string;
  likesCount: number;
  repliesCount: number;
  likedByMe: boolean;
  bookmarkedByMe: boolean;
  attachedProduct: ProductCardDTO | null;
  createdAt: string;
}

export interface SellerOverviewDTO {
  store: {
    id: string;
    name: string;
    slug: string;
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

export interface NotificationItemDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  actionUrl: string | null;
  mobileRoute: string | null;
  readAt: string | null;
  createdAt: string;
}
