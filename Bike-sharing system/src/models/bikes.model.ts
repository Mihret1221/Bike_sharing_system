import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from "typeorm";

export type BikeStatus = "available" | "rented" | "maintenance" | "inactive";
export type BikeCondition = "good" | "fair" | "damaged";

@Entity("bikes")
@Index(["bike_code"], { unique: true })
@Index(["status", "location"])
export class Bike {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 50 })
  bike_code!: string;

  @Column({ type: "int", nullable: true })
  category_id!: number | null;

  @Column({ type: "varchar", length: 20, default: "available" })
  status!: BikeStatus;

  @Column({ type: "varchar", length: 20, default: "good" })
  condition!: BikeCondition;

  @Column({ type: "varchar", length: 255, nullable: true })
  location!: string | null;

  @Column({ type: "decimal", precision: 9, scale: 6, nullable: true })
  latitude!: string | null;

  @Column({ type: "decimal", precision: 9, scale: 6, nullable: true })
  longitude!: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  created_at!: Date;

  @UpdateDateColumn({ type: "timestamptz" })
  updated_at!: Date;
}
