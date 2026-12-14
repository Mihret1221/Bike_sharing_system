import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index, JoinColumn, ManyToOne } from "typeorm";
import { Bike } from "./bikes.model.js";

export type MaintenanceStatus = "reported" | "in_progress" | "completed" | "rejected";

@Entity("maintenance_records")
@Index(["bike_id", "status"])
export class MaintenanceRecord {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  bike_id!: number;

  @ManyToOne(() => Bike)
  @JoinColumn({ name: "bike_id" })
  bike!: Bike;

  @Column({ type: "int", nullable: true })
  reporter_user_id!: number | null;

  @Column({ type: "int", nullable: true })
  assigned_admin_id!: number | null;

  @Column({ type: "varchar", length: 20, default: "reported" })
  status!: MaintenanceStatus;

  @Column({ type: "text" })
  description!: string;

  @Column({ type: "text", nullable: true })
  resolution_note!: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  created_at!: Date;

  @UpdateDateColumn({ type: "timestamptz" })
  updated_at!: Date;
}
