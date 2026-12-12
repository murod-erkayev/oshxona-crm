import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  ValueTransformer,
} from 'typeorm';

/** Postgres numeric/bigint string qaytaradi — biz number sifatida ishlatamiz. */
export const numeric: ValueTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};

// ---------------------------------------------------------------- Kategoriya
@Entity('categories')
export class Category {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: 64 })
  name!: string;

  /** Emoji ikonka (ixtiyoriy): 🍲 🥤 🫓 ... */
  @Column({ type: 'varchar', length: 8, nullable: true })
  icon!: string | null;

  @Column({ default: 0 })
  sort!: number;

  @OneToMany(() => MenuItem, (m) => m.category)
  items!: MenuItem[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

// ---------------------------------------------------------------- Menyu
@Entity('menu_items')
export class MenuItem {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  categoryId!: number;

  @ManyToOne(() => Category, (c) => c.items, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'categoryId' })
  category!: Category;

  @Column({ length: 80 })
  name!: string;

  /** Narx, so'mda (butun son) */
  @Column({ type: 'integer' })
  price!: number;

  /** Yarim porsiya narxi. null bo'lsa price/2 ishlatiladi. */
  @Column({ type: 'integer', nullable: true })
  halfPrice!: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  photoUrl!: string | null;

  /** Bugungi menyuda (⭐ Bugun tabida chiqadi) */
  @Column({ default: false })
  isToday!: boolean;

  /** Ixtiyoriy: bugun nechta porsiya tayyorlangan (qoldiqni ko'rsatish uchun) */
  @Column({ type: 'integer', nullable: true })
  stock!: number | null;

  /** O'chirish = arxivlash. Eski cheklar buzilmasligi uchun. */
  @Column({ default: false })
  archived!: boolean;

  @Column({ default: 0 })
  sort!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

// ---------------------------------------------------------------- Chek
/** cash — naqd, card — karta, debt — nasiya (qarzga, customerId majburiy) */
export type PaymentType = 'cash' | 'card' | 'debt';

@Entity('orders')
@Index(['createdAt'])
export class Order {
  /** UUID client'da yaratiladi — offline navbat qayta yuborilganda dublikat bo'lmaydi */
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 8 })
  paymentType!: PaymentType;

  @Column({ type: 'integer' })
  total!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  /** Telegram user id */
  @Column({ type: 'bigint', transformer: numeric })
  createdBy!: number;

  /** Client vaqti (offline bo'lsa ham to'g'ri vaqt yoziladi) */
  @Column({ type: 'timestamptz' })
  createdAt!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  syncedAt!: Date;

  @Column({ default: false })
  canceled!: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  canceledAt!: Date | null;

  /** Bekor qilish sababi (majburiy) va kim bekor qilgani */
  @Column({ type: 'varchar', length: 200, nullable: true })
  cancelReason!: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: numeric })
  canceledBy!: number | null;

  /** Nasiya cheki bo'lsa — qarzdor mijoz */
  @Index()
  @Column({ type: 'integer', nullable: true })
  customerId!: number | null;

  @ManyToOne(() => Customer, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'customerId' })
  customer!: Customer | null;

  @OneToMany(() => OrderItem, (i) => i.order, { cascade: true })
  items!: OrderItem[];
}

@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column('uuid')
  orderId!: string;

  @ManyToOne(() => Order, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order!: Order;

  /** Kalkulyatordan kiritilgan erkin summa bo'lsa — null */
  @Column({ type: 'integer', nullable: true })
  menuItemId!: number | null;

  /** Sotilgan paytdagi nom va narx nusxasi */
  @Column({ length: 80 })
  name!: string;

  @Column({ type: 'integer' })
  price!: number;

  @Column({ type: 'integer', nullable: true })
  halfPrice!: number | null;

  /** 1, 1.5, 2 ... */
  @Column({ type: 'numeric', precision: 6, scale: 2, transformer: numeric })
  qty!: number;

  @Column({ type: 'integer' })
  lineTotal!: number;
}

// ---------------------------------------------------------------- Smena
@Entity('shifts')
export class Shift {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'timestamptz' })
  openedAt!: Date;

  @Column({ type: 'timestamptz' })
  closedAt!: Date;

  @Column({ type: 'integer' })
  expectedCash!: number;

  @Column({ type: 'integer' })
  countedCash!: number;

  @Column({ type: 'integer' })
  cardTotal!: number;

  @Column({ type: 'integer' })
  ordersCount!: number;

  @Column({ type: 'bigint', transformer: numeric })
  closedBy!: number;
}

// ---------------------------------------------------------------- Nasiya
/** Qarzga ovqatlanadigan mijoz. O'chirilmaydi — faqat arxivlanadi. */
@Entity('customers')
export class Customer {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ default: false })
  archived!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/** Qarzni qaytarish. Qarz = nasiya cheklari − to'lovlar (bekor qilinganlar hisoblanmaydi). */
@Entity('debt_payments')
export class DebtPayment {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index()
  @Column()
  customerId!: number;

  @ManyToOne(() => Customer, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'customerId' })
  customer!: Customer;

  @Column({ type: 'integer' })
  amount!: number;

  /** Qarz qanday qaytarildi: naqd kassaga tushadi (smena hisobiga kiradi) */
  @Column({ type: 'varchar', length: 8 })
  method!: 'cash' | 'card';

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  paidAt!: Date;

  @Column({ type: 'bigint', transformer: numeric })
  createdBy!: number;

  @Column({ default: false })
  canceled!: boolean;

  @Column({ type: 'varchar', length: 200, nullable: true })
  cancelReason!: string | null;
}

// ---------------------------------------------------------------- Xarajat
@Entity('expenses')
@Index(['spentAt'])
export class Expense {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: 80 })
  name!: string;

  /** So'mda */
  @Column({ type: 'integer' })
  amount!: number;

  /** Xarajat sanasi/vaqti (hisobot shu bo'yicha) */
  @Column({ type: 'timestamptz' })
  spentAt!: Date;

  /** Bitta xabar bilan kiritilganlar bitta guruh — "↩ Bekor qilish" hammasini o'chiradi */
  @Column({ type: 'varchar', length: 36, nullable: true })
  batch!: string | null;

  @Column({ type: 'bigint', transformer: numeric })
  createdBy!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

// ---------------------------------------------------------------- AI qoralama
export interface DraftItem {
  name: string;
  price: number;
  categoryName: string;
  halfPrice?: number | null;
  /** Bazada mos ovqat topilsa — uning id'si (narx yangilanadi) */
  matchId?: number | null;
  isToday?: boolean;
}

@Entity('menu_drafts')
export class MenuDraft {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'text' })
  sourceText!: string;

  @Column({ type: 'jsonb' })
  items!: DraftItem[];

  /** Ovoz bilan aytilgan "bugungi menyu" bo'lsa — boshqa ovqatlar bugungidan olib tashlanadi */
  @Column({ default: false })
  replaceToday!: boolean;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status!: 'pending' | 'applied' | 'canceled';

  @Column({ type: 'bigint', transformer: numeric })
  createdBy!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

// ---------------------------------------------------------------- Ishchilar
/** Botdan superadmin qo'shadi. O'chirish = active false (kirish yopiladi, tarix qoladi). */
@Entity('staff')
export class Staff {
  /** Telegram user id */
  @PrimaryColumn({ type: 'bigint', transformer: numeric })
  tgId!: number;

  @Column({ length: 80, default: '' })
  name!: string;

  @Column({ type: 'varchar', length: 12 })
  role!: 'admin' | 'kassir' | 'oshpaz';

  @Column({ default: true })
  active!: boolean;

  @Column({ type: 'bigint', transformer: numeric })
  addedBy!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

export const ENTITIES = [Staff, Category, MenuItem, Customer, Order, OrderItem, DebtPayment, Expense, Shift, MenuDraft];
