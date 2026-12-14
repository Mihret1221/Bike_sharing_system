import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from "typeorm";

@Entity("identity_verifications")
@Index(["user_id", "created_at"])
export class IdentityVerification {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  user_id!: number;

  @Column({ type: "varchar", length: 40 })
  provider!: string;

  @Column({ type: "varchar", length: 24, default: "pending" })
  status!: "pending" | "verified" | "failed";

  @Column({ type: "varchar", length: 255, nullable: true, unique: true })
  provider_reference!: string | null;

  @Column({ type: "jsonb", nullable: true })
  details!: Record<string, unknown> | null;

  @Column({ type: "timestamptz", nullable: true })
  verified_at!: Date | null;

  @CreateDateColumn({ type: "timestamptz" })
  created_at!: Date;
}
