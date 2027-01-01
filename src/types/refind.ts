export type ReportType = "lost" | "found";
export type ReportStatus = "open" | "reunited";
export type ClaimStatus = "none" | "pending" | "approved" | "rejected" | "resolved";

export type ItemCategory =
  | "documents"
  | "electronics"
  | "wallets"
  | "bags"
  | "keysAndIds"
  | "eyewear"
  | "clothing"
  | "jewelry"
  | "drinkware"
  | "umbrellas"
  | "books"
  | "sports"
  | "pets"
  | "medical"
  | "accessories";

export interface CategoryMeta {
  id: ItemCategory;
  label: string;
  shortLabel: string;
}

export const FEATURED_CATEGORY_IDS: ItemCategory[] = [
  "documents",
  "electronics",
  "wallets",
  "bags",
];

export const ITEM_CATEGORIES: CategoryMeta[] = [
  { id: "documents", label: "IDs & Documents", shortLabel: "IDs & Docs" },
  { id: "electronics", label: "Electronics", shortLabel: "Electronics" },
  { id: "wallets", label: "Wallets & Cards", shortLabel: "Wallets" },
  { id: "bags", label: "Bags & Luggage", shortLabel: "Bags" },
  { id: "keysAndIds", label: "Keys & Badges", shortLabel: "Keys" },
  { id: "eyewear", label: "Glasses & Eyewear", shortLabel: "Eyewear" },
  { id: "clothing", label: "Clothing & Shoes", shortLabel: "Clothing" },
  { id: "jewelry", label: "Jewelry & Watches", shortLabel: "Jewelry" },
  { id: "drinkware", label: "Drinkware", shortLabel: "Drinkware" },
  { id: "umbrellas", label: "Umbrellas", shortLabel: "Umbrellas" },
  { id: "books", label: "Books & Stationery", shortLabel: "Books" },
  { id: "sports", label: "Sports & Gear", shortLabel: "Sports" },
  { id: "pets", label: "Pets & Collars", shortLabel: "Pets" },
  { id: "medical", label: "Medical & Health", shortLabel: "Medical" },
  { id: "accessories", label: "Other Accessories", shortLabel: "Other" },
];

export interface NamedColor {
  name: string;
  hex: string;
  argb: number;
}

export const ITEM_COLORS: NamedColor[] = [
  { name: "Black", hex: "#18181B", argb: 0xff18181b },
  { name: "Navy", hex: "#1E3A5F", argb: 0xff1e3a5f },
  { name: "Charcoal", hex: "#4B5563", argb: 0xff4b5563 },
  { name: "Silver", hex: "#94A3B8", argb: 0xff94a3b8 },
  { name: "White", hex: "#E5E7EB", argb: 0xffe5e7eb },
  { name: "Tan", hex: "#A47148", argb: 0xffa47148 },
  { name: "Forest Green", hex: "#1B5E3C", argb: 0xff1b5e3c },
  { name: "Burgundy", hex: "#7F1D3A", argb: 0xff7f1d3a },
];

export function findItemColor(name: string): NamedColor {
  const normalized = name.trim().toLowerCase();
  return (
    ITEM_COLORS.find((c) => c.name.toLowerCase() === normalized) ??
    ITEM_COLORS[0]
  );
}

export function categoryLabel(category: ItemCategory | string): string {
  return (
    ITEM_CATEGORIES.find((c) => c.id === category)?.label ?? "Accessories"
  );
}

export interface ItemPhoto {
  label: string;
  remoteUrl?: string;
  thumbnailUrl?: string;
  storagePath?: string;
  bytesBase64?: string;
  previewDataUrl?: string;
}

export interface HandoverMessage {
  id: string;
  claimId?: string;
  senderName: string;
  senderId: string;
  senderRole?: "owner" | "finder" | "member";
  text: string;
  timestamp: string;
  isVerificationAnswer: boolean;
  suggestedMeetup?: string | null;
  proofPhotoUrl?: string | null;
  proofPhotoPath?: string | null;
  attachmentPhotoUrl?: string | null;
  attachmentPhotoPath?: string | null;
}

export interface ReportClaim {
  id: string;
  reportId: string;
  claimantId: string;
  claimantName: string;
  status: Exclude<ClaimStatus, "none">;
  verifiedByClaimant: boolean;
  verificationAnswer?: string | null;
  proofPhotoUrl?: string | null;
  proofPhotoPath?: string | null;
  handoverPhotoUrl?: string | null;
  handoverPhotoPath?: string | null;
  handoverNote?: string | null;
  handoverCode?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: HandoverMessage[];
}

export type CustodyStatus = "with_finder" | "handed_to_desk";
export type ContactPreference = "in_app_chat" | "public_meetup" | "desk_dropoff";

export interface ItemReport {
  id: string;
  caseCode: string;
  type: ReportType;
  status: ReportStatus;
  title: string;
  category: ItemCategory;
  colorName: string;
  colorValue: number;
  brand: string;
  description: string;
  photos: ItemPhoto[];
  visualTags: string[];
  buildingId: string;
  locationNote: string;
  x: number;
  y: number;
  lat: number;
  lng: number;
  occurredAt: string;
  createdAt: string;
  updatedAt?: string;
  routeZoneIds: string[];
  reporterName: string;
  reporterId: string;
  isMine: boolean;
  verificationQuestion: string;
  custodyStatus?: CustodyStatus;
  custodyLocation?: string;
  contactPreference?: ContactPreference;
  rewardOffered?: boolean;
  rewardLabel?: string;
  privateProofNote?: string;
  verifiedByCurrentUser: boolean;
  claimStatus: ClaimStatus;
  handoverCode?: string | null;
  claims?: ReportClaim[];
  flagged: boolean;
  flagReason?: string | null;
  messages: HandoverMessage[];
  resolvedAt?: string | null;
  resolutionNote?: string | null;
}

export interface VisitedRouteStop {
  id: string;
  label: string;
  area: string;
  lat: number;
  lng: number;
  visitedAt: string;
  source: "gps" | "search" | "map" | "report";
}

export interface GeoPlaceResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
  source: "amap" | "nominatim";
}

export interface MatchScoreBreakdown {
  combinedScore: number;
  contextScore: number;
  visualScore: number | null;
  categoryPoints: number;
  colorPoints: number;
  brandKeywordPoints: number;
  proximityPoints: number;
  timePoints: number;
  distanceMeters: number;
  routeDistanceMeters: number | null;
  matchedRouteStopLabel: string | null;
  timeDeltaHours: number;
  baselineRank: number;
  combinedRank: number;
  summary: string;
}

export interface MatchCandidate {
  report: ItemReport;
  breakdown: MatchScoreBreakdown;
}

export interface AiMatchVerdict {
  isSameItem: boolean;
  confidence: number;
  verdict: string;
  detectedQueryItem?: string;
  matchingFeatures: string[];
  differences: string[];
  reasoning: string;
  model?: string;
}

export interface VisualSearchResult {
  nearby: Array<{
    report: ItemReport;
    resultGroup: "nearby" | "outside_area";
    retrievalScore: number;
    distanceMeters: number;
  }>;
  outsideAreaSuggestions: Array<{
    report: ItemReport;
    resultGroup: "nearby" | "outside_area";
    retrievalScore: number;
    distanceMeters: number;
  }>;
  checkedReports: number;
  isExhaustive: boolean;
  queryProfile: Record<string, unknown>;
}

export interface UserProfile {
  id: string;
  name: string;
  memberCode: string;
  email: string;
  isGuest: boolean;
  matchAlerts: boolean;
}

export interface AutoMatchAlert {
  id: string;
  lostReportId: string;
  foundReportId: string;
  title: string;
  subtitle: string;
  score: number;
  createdAt: string;
  isRead: boolean;
}

export interface AccountStatePayload {
  savedReportIds: string[];
  visitedStops: VisitedRouteStop[];
  autoMatchAlerts: AutoMatchAlert[];
  darkMode: boolean;
  matchAlerts: boolean;
}

export const PENDING_MATCH_PHOTO_STORAGE_KEY = "refind_pending_match_photo_v1";
