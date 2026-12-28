
export enum ServiceType {
  CUT = 'Corte',
  BEARD = 'Barba',
  COMBO = 'Combo', // Cut + Beard
  PRODUCT = 'Produto', // Standalone product sale
  OTHER = 'Outros'
}

export enum ClientType {
  NEW = 'Novidade',
  RETURNING = 'Da Casa'
}

export type BarberOption = {
  id: string;
  name: string;
  photoPath?: string | null;
  barbershopId?: string; // Added for multi-tenancy
  active?: boolean;
};

export type BarbershopBusinessDayKey =
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday';

export type BarbershopBusinessDay = {
  active: boolean;
  open: string;
  close: string;
};

export type BarbershopBusinessHours = Record<BarbershopBusinessDayKey, BarbershopBusinessDay>;

export type Barbershop = {
  id: string;
  financialTimezone?: string | null;
  operationalTimezone?: string | null;
  name: string;
  slug: string;
  phone?: string | null;
  address?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
  description?: string | null;
  instagramUrl?: string | null;
  googleReviewsUrl?: string | null;
  googleReviewsEnabled?: boolean;
  whatsapp?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  businessHours?: BarbershopBusinessHours | null;
  hasConfiguredBusinessHours?: boolean;
  slotStepMinutes?: number | null;
  hasConfiguredSlotStepMinutes?: boolean;
  active: boolean;
};

export interface ProductItem {
  id: string;
  name: string;
  price: number;
  // Commission rate removed as requested
}

export interface Service {
  id: string;
  name: string;
  price: number;
  barbershopId?: string; // Added for multi-tenancy
  durationMinutes: number;
  commissionRate?: number;
  active?: boolean;
}

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface Appointment {
  id: string;
  barbershopId?: string; // New field for multi-tenancy
  barberId?: string;
  serviceId?: string;
  financialRecordId?: string;
  commissionRate?: number; // Added to preserve the commission rate at the time of booking
  clientName: string;
  clientPhone?: string;
  // E-mail opcional do cliente no booking público: só viaja até a API para a confirmação, não é salvo no banco.
  clientEmail?: string;
  // Resultado da confirmação por e-mail devolvido pela API (sent/failed/skipped); só exibição na tela de sucesso.
  emailConfirmation?: 'sent' | 'failed' | 'skipped';
  barberName: string;
  serviceType: string;
  serviceValue: number;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  notes?: string;
  // Anti-robô do booking público (Camadas 1 e 2): só viaja até a API, não é salvo no banco.
  publicBookingAntiSpam?: { website?: string; formStartedAt?: number; turnstileToken?: string; idempotencyKey?: string };
  createdAt: string;
  updatedAt: string;
}

export interface Client {
  id: string;
  appointmentId?: string;
  barberId?: string;
  name: string;
  phone?: string;        // Optional Phone
  birthDate?: string;    // Optional Birth Date (YYYY-MM-DD)
  address?: string;      // Optional Address
  barberName: string;
  serviceType: ServiceType;
  clientType: ClientType;
  serviceValue: number;
  extraValue: number; // For additional services
  totalValue: number;
  commissionValue: number; // The exact commission value calculated at time of sale
  timestamp: number; // Date.now()
  description?: string; // Notes
  products: ProductItem[]; // List of products sold with this service
}

export interface ClientFormData extends Omit<Client, 'id' | 'timestamp'> {
  timeStr: string;
}

export interface Vale {
  id: string;
  barberId?: string;
  barbershopId?: string;
  barberName: string;
  value: number;
  description: string;
  timestamp: number;
  status?: 'active' | 'reversed';
}

export type ValeFormData = Omit<Vale, 'id' | 'timestamp' | 'barbershopId' | 'status'>;

export type CommissionPaymentMethod = 'pix' | 'cash' | 'bank_transfer' | 'card' | 'other';

/**
 * Pagamento efetivo de comissão de um profissional num período,
 * separado do fechamento mensal de conferência. Os valores de comissão,
 * vales e saldo são o retrato no momento do registro.
 */
export interface CommissionPayment {
  id: string;
  barberId: string;
  barbershopId?: string;
  barberName: string;
  periodMonth: string;
  commissionAmount: number;
  advancesAmount: number;
  balanceAmount: number;
  amountPaid: number;
  paymentMethod: CommissionPaymentMethod;
  paidAt: string;
  note?: string | null;
  status: 'paid' | 'reversed';
  createdBy?: string;
  reversedAt?: string | null;
  reversalReason?: string | null;
  idempotencyKey?: string;
}

export interface DailyHistory {
  id: string;
  date: number;
  clients: Client[];
  vales: Vale[];
  summary: {
    totalClients: number;
    totalSales: number;
    netCommission: number;
  };
}

export interface AppSettings {
  shopName: string;
  logoUrl: string;
  priceCut: number;
  priceBeard: number;
  priceCombo: number;
  priceProduct: number; // Default/Fallback price
  products: ProductItem[]; // List of specific products
  commissionRate: number; // Service Commission Percentage (e.g., 50)
  barbers: BarberOption[]; // List of registered barbers
  services: Service[];
}

export type PlanType = 'trial' | 'pro_monthly' | 'vip_monthly' | 'admin_life';

export interface UserProfile {
  ownerName: string;
  shopName: string;
  email: string;
  startDate: number;
  isPro: boolean;
  planType: PlanType;
  barberId?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'Sua barbearia',
  logoUrl: '',
  priceCut: 50,
  priceBeard: 30,
  priceCombo: 70,
  priceProduct: 0,
  products: [],
  commissionRate: 50,
  barbers: [], // Will be updated to BarberOption[]
  services: [
    { id: 'cut', name: ServiceType.CUT, price: 50, durationMinutes: 30 },
    { id: 'beard', name: ServiceType.BEARD, price: 30, durationMinutes: 20 },
    { id: 'combo', name: ServiceType.COMBO, price: 70, durationMinutes: 50 },
    { id: 'other', name: ServiceType.OTHER, price: 0, durationMinutes: 30 }
  ]
};
