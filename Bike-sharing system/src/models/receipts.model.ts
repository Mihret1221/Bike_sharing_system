import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from "typeorm";

@Entity("receipts")
@Index(["payment_id"], { unique: true })
export class Receipt {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int", unique: true })
  payment_id!: number;

  @Column({ type: "varchar", length: 80, unique: true })
  receipt_number!: string;

  @Column({ type: "jsonb" })
  details!: Record<string, unknown>;

  @CreateDateColumn({ type: "timestamptz" })
  issued_at!: Date;
}
