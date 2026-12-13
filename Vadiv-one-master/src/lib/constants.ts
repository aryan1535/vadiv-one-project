// Allowed values for String "enum" columns, with human labels.

export const LOCATION_TYPES = {
  CORPORATE_OFFICE: "Corporate office",
  MANUFACTURING: "Manufacturing unit",
  CENTRAL_WAREHOUSE: "Central warehouse",
  REGIONAL_WAREHOUSE: "Regional warehouse",
  COMPANY_STORE: "Company-owned store",
  FRANCHISE_STORE: "Franchise outlet",
} as const;
export type LocationType = keyof typeof LOCATION_TYPES;
export const STOCK_HOLDING_TYPES: LocationType[] = [
  "CENTRAL_WAREHOUSE", "REGIONAL_WAREHOUSE", "COMPANY_STORE", "FRANCHISE_STORE", "MANUFACTURING",
];
export const SELLING_TYPES: LocationType[] = ["COMPANY_STORE", "FRANCHISE_STORE"];
export const WAREHOUSE_TYPES: LocationType[] = ["CENTRAL_WAREHOUSE", "REGIONAL_WAREHOUSE"];

export const PRODUCT_STATUS = ["DRAFT", "ACTIVE", "DISCONTINUED", "ARCHIVED"] as const;
export const UK_SIZES = ["5", "6", "7", "8", "9", "10", "11", "12"];
export const COLOURS = ["Tan", "Brown", "Dark Brown", "Black", "Cherry", "Olive", "Natural", "Navy", "Grey"];

export const INVENTORY_TX_TYPES = {
  GOODS_RECEIPT: "Goods receipt",
  TRANSFER_OUT: "Transfer out",
  TRANSFER_IN: "Transfer in",
  POS_SALE: "POS sale",
  ONLINE_SALE: "E-commerce sale",
  CUSTOMER_RETURN: "Customer return",
  SUPPLIER_RETURN: "Supplier return",
  ADJUSTMENT: "Stock correction",
  CYCLE_COUNT: "Cycle count adjustment",
  DAMAGE: "Damaged goods",
  INSPECTION: "Return inspection",
  PRODUCTION_RECEIPT: "Production receipt",
  RESERVE: "Reservation",
  RELEASE: "Reservation release",
} as const;
export type InventoryTxType = keyof typeof INVENTORY_TX_TYPES;
export type StockBucket = "ON_HAND" | "RESERVED" | "DAMAGED" | "QUARANTINE";

export const TRANSFER_STATUS = ["REQUESTED", "APPROVED", "DISPATCHED", "RECEIVED", "REJECTED", "CANCELLED"] as const;
export const PO_STATUS = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"] as const;

export const PAYMENT_METHODS = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Debit card",
  CREDIT_CARD: "Credit card",
  BANK_TRANSFER: "Bank transfer",
  GIFT_CARD: "Gift card",
  STORE_CREDIT: "Store credit",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export const RETURN_REASONS = ["Size issue", "Colour not as expected", "Defective / manufacturing fault", "Damaged in use", "Changed mind", "Other"];
export const RETURN_CONDITIONS = { SELLABLE: "Back to sellable stock", QUARANTINE: "Quarantine (inspect later)", DAMAGED: "Damaged" } as const;

export const LEAD_STAGES = {
  NEW: "New Lead",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  MEETING: "Meeting Scheduled",
  PROPOSAL: "Proposal Sent",
  NEGOTIATION: "Negotiation",
  APPROVED: "Approved",
  CONVERTED: "Converted",
  LOST: "Lost",
} as const;
export type LeadStage = keyof typeof LEAD_STAGES;
export const LEAD_SOURCES = ["WEBSITE", "FRANCHISE_ENQUIRY", "RETAIL_ENQUIRY", "DISTRIBUTOR_ENQUIRY", "WHOLESALE_ENQUIRY", "SOCIAL_MEDIA", "REFERRAL", "EXHIBITION", "DIRECT"];
export const LEAD_TYPES = ["FRANCHISE", "RETAIL", "DISTRIBUTOR", "WHOLESALE"];

export const FRANCHISE_STAGES = ["ENQUIRY", "APPLICATION", "VERIFICATION", "APPROVED", "AGREEMENT", "SETUP", "ACTIVE", "SUSPENDED", "TERMINATED"] as const;

export const INTERACTION_TYPES = ["NOTE", "CALL", "COMPLAINT", "FEEDBACK", "FOLLOW_UP", "WARRANTY"];
export const CUSTOMER_SOURCES = ["WALK_IN", "WEBSITE", "INSTAGRAM", "REFERRAL", "EXHIBITION", "MARKETPLACE"];

export const EXPENSE_CATEGORIES = ["RENT", "UTILITIES", "MARKETING", "TRAVEL", "MAINTENANCE", "SUPPLIES", "LOGISTICS", "OTHER"];
export const LEAVE_TYPES = ["CASUAL", "SICK", "EARNED", "UNPAID"];
export const EVENT_TYPES = ["FESTIVAL", "STORE", "LAUNCH", "PROMOTION", "FRANCHISE", "TARGET", "DEADLINE", "CORPORATE"];
export const CAMPAIGN_TYPES = ["FESTIVAL", "SEASONAL", "LAUNCH", "LOYALTY", "WIN_BACK", "CLEARANCE"];

// Chart of accounts codes used by automatic postings.
export const ACC = {
  CASH: "1000",
  BANK: "1010",
  CARD_UPI_CLEARING: "1020",
  AR_CUSTOMERS: "1100",
  AR_FRANCHISE: "1110",
  INVENTORY: "1200",
  RAW_MATERIALS: "1210",
  WIP: "1220",
  GRNI: "2020",
  GST_INPUT: "1300",
  AP_SUPPLIERS: "2000",
  AP_VADIV: "2010", // franchise books: payable to Vadiv for stock
  GST_OUTPUT: "2100",
  SALARY_PAYABLE: "2200",
  STATUTORY_PAYABLE: "2210",
  STORE_CREDIT: "2300",
  EQUITY: "3000",
  SALES: "4000",
  SALES_RETURNS: "4010",
  FRANCHISE_SALES: "4100",
  ROYALTY_INCOME: "4110",
  COGS: "5000",
  SALARY_EXPENSE: "5100",
  OPERATING_EXPENSE: "5200",
  INVENTORY_LOSS: "5300",
  PRODUCTION_VARIANCE: "5400",
} as const;
