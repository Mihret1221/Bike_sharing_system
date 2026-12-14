import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from "typeorm";

@Entity("fare_rules")
@Index(["is_active", "effective_from"])
export class FareRule {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 100 })
  name!: string;

  @Column({ type: "varchar", length: 3, default: "ETB" })
  currency!: string;

  @Column({ type: "decimal", precision: 10, scale: 2, default: 0 })
  unlock_fee!: string;

  @Column({ type: "decimal", precision: 10, scale: 2 })
  per_minute_rate!: string;

  @Column({ type: "decimal", precision: 10, scale: 2, default: 0 })
  minimum_fare!: string;

  @Column({ type: "boolean", default: true })
  is_active!: boolean;

  @Column({ type: "timestamptz", default: () => "now()" })
  effective_from!: Date;

  @CreateDateColumn({ type: "timestamptz" })
  created_at!: Date;
}
