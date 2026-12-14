import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from "typeorm";

@Entity("qr_codes")
export class QrCode {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 255, unique: true })
  qr_value!: string;

  @Column({ type: "varchar", length: 50 })
  device_id!: string; 

  @Column({ type: "int", nullable: true })
  bike_id!: number | null;

  @Column({ type: "boolean", default: true })
  is_active!: boolean;

  @CreateDateColumn({ type: "timestamp" })
  created_at!: Date;
}
