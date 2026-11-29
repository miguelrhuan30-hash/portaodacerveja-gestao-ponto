
export type TaskStatus = 'A_FAZER' | 'EM_EXECUCAO' | 'CONCLUIDA' | 'VENCIDA';
export type RecurrenceType = 'NENHUMA' | 'DIARIA' | 'SEMANAL' | 'QUINZENAL' | 'MENSAL';
export type ShortageUrgency = 'BAIXA' | 'MEDIA' | 'ALTA';
export type ShortageStatus = 'PENDENTE' | 'COMPRADO' | 'RECEBIDO';

export interface BranchLocation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius: number; 
  address: string;
  active: boolean;
}

export interface CompanySettings {
  name: string;
  lat: number;
  lng: number;
  radius: number; 
  address: string;
}

export interface TaskPhotoRequirement {
  id: string;
  title: string;
}

export interface TaskEvidence {
  requirementId: string;
  title: string;
  url: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  archived?: boolean;
  completedAt?: number;
  requirePhoto: boolean;
  photoRequirements?: TaskPhotoRequirement[];
  evidences?: TaskEvidence[];
  
  // Agendamento tipo Google Calendar
  startDate: number; // Timestamp de início
  endDate: number;   // Timestamp de fim
  allDay: boolean;
  
  recurrence: {
    type: RecurrenceType;
    groupId?: string; // Para identificar tarefas que pertencem à mesma série
    horizon?: number; // Dias a cobrir na geração de recorrências
  };
  
  createdAt: number;
  assignedUserIds: string[];
}

export interface ProductShortage {
  id: string;
  productName: string;
  category: string;
  quantity: string;
  urgency: ShortageUrgency;
  status: ShortageStatus;
  requestedBy: string;
  requestedAt: number;
  notes?: string;
  archived?: boolean;
  // Lista de compras (sugestão do gestor ou aviso do operador)
  origin?: 'OPERADOR' | 'SUGESTAO';
  code?: string;
  listTitle?: string;         // ex.: Semana 16 a 22/11
  lastSupplier?: string;      // último fornecedor em que compramos
  orderSupplier?: string;     // fornecedor escolhido para ESTE pedido (troca quando o atual está em falta)
  suggestedSupplier?: string; // onde comprar (sugestão do gestor), quando não há histórico
  lastCost?: number;          // último valor pago (por unidade)
  lastDate?: string;          // data dessa compra
}

export interface AttendanceEntry {
  id: string;
  employeeId: string;
  employeeName: string;
  type: 'ENTRADA' | 'SAIDA';
  timestamp: number;
  dateStr?: string; // Data local YYYY-MM-DD para agrupamento
  photoUrl: string; // URL da selfie ou da evidência manual
  location: {
    lat: number;
    lng: number;
    address?: string;
    distanceFromBase?: number;
    locationName?: string;
  };
  // Campos para Saída Forçada (Gestão)
  isForced?: boolean;
  forcedBy?: string; // ID do gestor
  forcedReason?: string;
  evidenceUrl?: string; // URL da foto da câmera/comprovante
}

export interface DaySchedule {
  enabled: boolean; // Se false, é folga fixa (ex: Domingo)
  start: string; // "08:00"
  end: string;   // "17:00"
  breakDuration: number; // Minutos de intervalo (ex: 60)
}

export interface ScheduleException {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'OFF' | 'WORK' | 'COMPENSATION' | 'ABSENCE';
  note?: string; // Ex: "Troca de turno", "Feriado trabalhado"
  // Se for WORK ou COMPENSATION, define o horário específico desse dia:
  start?: string;
  end?: string;
  breakDuration?: number;
  
  isExtraShift?: boolean; // Se true, é pago à parte e ignora o banco de horas
  deductFromBank?: boolean; // Se true (e type=OFF), desconta as horas originais do banco
  originalDuration?: number; // Duração em horas que deveria ter sido trabalhada (para cálculo de débito)
  
  // Novos campos de rastreabilidade:
  linkedDate?: string; // A data original da folga ou compensação
  isDilutedCompensation?: boolean; // True se for horas picadas na semana

  // Novos campos de Falta:
  absenceType?: 'JUSTIFIED' | 'UNJUSTIFIED'; // Só preenchido se type === 'ABSENCE'
  absenceReason?: string; // Motivo (ex: "Doença", "Atraso", "Sem justificativa")
  attachmentUrl?: string; // URL da foto do atestado (para faltas justificadas)
}

export interface WorkSchedule {
  type: 'FLEXIBLE' | 'FIXED';
  
  // Se FLEXIBLE:
  dailyHours?: number; // Ex: 8h
  weeklyHours?: number; // Ex: 44h
  workDays?: number[]; // [0-6] (0=Domingo, 1=Segunda...)

  // Se FIXED:
  weekDayConfig?: Record<number, DaySchedule>; // 0 (Dom) a 6 (Sáb)
  monthlyExceptions?: ScheduleException[]; // Lista de exceções pontuais
  
  flexible?: boolean; // Mantido para retrocompatibilidade visual
}

export interface TimeBankTransaction {
  id: string;
  userId: string;
  date: number; // Timestamp
  amount: number; // Horas em decimal (ex: 1.5 ou -2.0)
  type: 'AUTO' | 'MANUAL_ADJUSTMENT' | 'PAYMENT';
  description: string; // Ex: "Hora extra do dia 15" ou "Desconto em folha"
  authorId: string; // Quem fez o ajuste
}

// Interface de Sessão de Caixa
export interface CashSession {
  id: string;
  userId: string;
  userName: string;
  openTime: number; // Timestamp
  closeTime?: number; // Timestamp
  openValue: number; // Fundo de caixa
  closeValue?: number; // Valor conferido no fechamento
  salesDiff?: number; // Diferença (Fechamento - Abertura)
  status: 'OPEN' | 'CLOSED';
  notes?: string;
}

// Novos Tipos para Eventos de Caixa
export type CashEventType = 'SANGRIA' | 'SALE_NO_ENTRY' | 'ENTRY_ERROR' | 'OTHER';

export interface CashEvent {
  id: string;
  sessionId: string; // ID da sessão de caixa pai
  type: CashEventType;
  amount: number; // Valor envolvido
  description: string;
  evidenceUrl?: string; // URL da foto
  createdAt: number; // Timestamp
  createdBy: string;
}

export interface PermissionSet {
  canManageTasks: boolean;
  canRecordAttendance: boolean;
  canViewReports: boolean;
  canManageUsers: boolean;
  canManageShortages: boolean;
  canManageCash: boolean; // Nova permissão
  canViewConferencia?: boolean;
  canManageConferencia?: boolean;
  canViewCompras?: boolean;   // Compras da semana + Notas (ver/executar)
  canManageCompras?: boolean; // Compras/Notas (gerenciar: importar lista, apagar)
}

export interface SystemUser {
  id: string;
  name: string;
  email: string;
  password?: string;
  avatar?: string;
  role: 'MASTER' | 'ADMIN' | 'EMPLOYEE';
  permissions: PermissionSet;
  active: boolean;
  weeklyHoursGoal?: number; // Deprecated em favor de workSchedule
  workSchedule?: WorkSchedule;
  timeBankBalance?: number; // Saldo atual acumulado (em horas decimais)
  bankBalance?: number; // Saldo em minutos (backup/precisão)
  points: number;
  firebaseUid?: string;
  fcmToken?: string;
  pending?: boolean; // Pediu acesso pelo "Criar conta com Google" e aguarda aprovação do dono
}

export enum AppTab {
  BOARD = 'tarefas',
  DASHBOARD = 'dashboard',
  ATTENDANCE = 'ponto',
  REPORTS = 'gestao',
  USERS = 'equipe',
  PROFILE = 'perfil',
  SHORTAGE = 'estoque',
  SCHEDULE = 'escala',
  CASH = 'caixa',
  FINANCIAL = 'financeiro',
  CONFERENCIA = 'conferencia',
  COMPRAS = 'compras',
  NOTAS = 'notas',
  COTACAO = 'cotacao'
}

export type PurchaseItemStatus = 'PENDENTE' | 'PEDIDO' | 'RECEBIDO';

export interface PurchaseItem {
  id: string;
  supplier: string;
  name: string;
  code?: string;
  priority: number;      // 1 = nunca pode faltar
  qty: number;           // quantidade a pedir (em unidades)
  unitCost?: number;
  status: PurchaseItemStatus;
  note?: string;
  updatedAt?: number;
  updatedBy?: string;
}

export interface PurchaseList {
  id: string;
  title: string;         // ex.: Semana 16 a 22/11
  createdAt: number;
  createdBy: string;
  archived?: boolean;
  items: PurchaseItem[];
}

export type InvoiceNoteStatus = 'ENVIADA' | 'LANCADA';

export interface InvoiceNote {
  id: string;
  supplier: string;
  noteDate: string;      // AAAA-MM-DD
  value?: number;
  note?: string;
  photoUrls: string[];
  status: InvoiceNoteStatus;  // LANCADA = custo/estoque já lançado no Menu
  // Pagamento: à vista nasce PAGO; a prazo fica EM ABERTO (com vencimento) até dar baixa
  paymentType?: 'AVISTA' | 'PRAZO';
  dueDate?: string;           // AAAA-MM-DD (a prazo)
  paid?: boolean;
  paidAt?: number;
  paidBy?: string;
  createdAt: number;
  createdBy: string;
  processedAt?: number;
}

export interface StockProduct {
  Categoria: string;
  Código: string;
  Nome: string;
  Quantidade: string;
  Medida: string;
  mov: string;
  done: boolean;
  // Hora exata (ms) em que o item foi contado. O ajuste no Menu usa isso para descontar as vendas
  // ocorridas entre a contagem e o ajuste, sem perder dados no meio do caminho.
  countedAt?: number;
}

export interface StockConference {
  id: string;
  name: string;
  createdAt: number; // Storing as timestamp number or Timestamp. Let's use number for consistency with other types, or any.
  createdBy: string;
  products: StockProduct[];
  totalItems: number;
  doneItems: number;
  status: 'pending' | 'done';
  // Gatilho de ajuste: quando a contagem é enviada, fica aguardando o ajuste de estoque no Menu
  adjustStatus?: 'AGUARDANDO_AJUSTE' | 'AJUSTADA';
  sentAt?: number;
  sentBy?: string;
  adjustedAt?: number;
}

export type CheckAlertStatus = 'ABERTO' | 'CONFERIDO' | 'AJUSTADO';

// Aviso de item a conferir (alguém viu algo estranho no estoque)
export interface CheckAlert {
  id: string;
  productName: string;
  code?: string;
  reason: string;          // ex.: sistema mostra esgotado, mas tem na prateleira
  seenQty?: number;        // quantidade vista/que o sistema mostra
  countedQty?: number;     // contagem física feita na conferência
  status: CheckAlertStatus;
  createdAt: number;
  createdBy: string;
  checkedAt?: number;
  checkedBy?: string;
  adjustedAt?: number;
}
