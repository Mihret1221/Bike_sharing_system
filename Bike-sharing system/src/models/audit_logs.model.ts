import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from "typeorm";

@Entity("audit_logs")
@Index(["created_at"])
@Index(["actor_id", "created_at"])
export class AuditLog {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int", nullable: true })
  actor_id!: number | null;

  @Column({ type: "varchar", length: 20, nullable: true })
  actor_role!: string | null;

  @Column({ type: "varchar", length: 100 })
  action!: string;

  @Column({ type: "varchar", length: 80 })
  entity!: string;

  @Column({ type: "varchar", length: 80, nullable: true })
  entity_id!: string | null;

  @Column({ type: "inet", nullable: true })
  ip_address!: string | null;

  @Column({ type: "jsonb", nullable: true })
  details!: Record<string, unknown> | null;

  @CreateDateColumn({ type: "timestamptz" })
  created_at!: Date;
}
