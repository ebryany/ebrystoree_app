/**
 * Server Functions: EbryOS Staff ERP Core:
 * - Overview, AI 15-Second Shift Briefing & Burnout Radar
 * - Live Attendance, Shift Schedule, & Shift Handover
 * - Approval Hub (Leave, Overtime, Reimbursement, EbryFlex EWA, anti-self-approval)
 * - Directory, Onboarding, Assets, & 1-Click Offboarding Kill-Switch
 * - Commission Engine, Payroll Engine ID (PPh 21 TER + BPJS) & OPEX Auto-Journal
 * - EbrySign Digital Contracts (SHA-256 + Audit Trail)
 * - Upgraded Tasks (`admin_tasks` create + assign) & Operator Fulfillment Desk
 */
import { createHash } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  calculateIndonesianMonthlyPayroll,
  getCurrentJakartaDate,
  getCurrentJakartaPeriodMonth,
  maskBankAccountNumber,
  type PtkpStatus,
} from "./staff.shared";

/* ============================================================================
 * 1. Dashboard Overview, Shift Briefing & Burnout Radar
 * ========================================================================== */

export const getStaffDashboardOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access, profile } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const today = getCurrentJakartaDate();
    const periodMonth = getCurrentJakartaPeriodMonth();

    const [
      todayAttRes,
      teamProfilesRes,
      announcementsRes,
      handoversRes,
      openTicketsRes,
      myTasksRes,
      myJobsRes,
      commissionsRes,
      recentAttendanceRes,
      recentFlowRunsRes,
      pendingLeavesRes,
      pendingReimbsRes,
      pendingEwaRes,
    ] = await Promise.all([
      sb
        .from("staff_attendance")
        .select("*")
        .eq("user_id", ctx.userId)
        .eq("work_date", today)
        .maybeSingle(),
      sb
        .from("staff_profiles")
        .select(
          "user_id, employee_code, full_name, department, job_title, employment_type, status, availability_status, availability_note, base_salary_idr, joined_at",
        )
        .eq("status", "active")
        .order("department", { ascending: true }),
      sb
        .from("internal_announcements")
        .select("*")
        .order("pinned", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(6),
      sb
        .from("staff_shift_handovers")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(5),
      sb
        .from("cs_tickets")
        .select("id, ticket_number, channel, customer_name, subject, priority, status, assigned_to, sla_due_at, created_at")
        .in("status", ["open", "in_progress", "escalated"])
        .order("sla_due_at", { ascending: true })
        .limit(12),
      sb
        .from("admin_tasks")
        .select("id, task_number, task_type, title, priority, status, assignee_id, due_at, created_at")
        .in("status", ["open", "in_progress", "blocked"])
        .order("created_at", { ascending: false })
        .limit(12),
      sb
        .from("operator_assignments")
        .select("id, order_id, operator_id, status, deadline_at, assigned_at")
        .in("status", ["assigned", "accepted", "in_progress"])
        .order("deadline_at", { ascending: true })
        .limit(15),
      sb
        .from("staff_commission_ledger")
        .select("commission_idr, status")
        .eq("staff_user_id", ctx.userId),
      sb
        .from("staff_attendance")
        .select("user_id, late_minutes, overtime_minutes, work_date")
        .gte("work_date", `${periodMonth}-01`),
      sb
        .from("staff_flow_runs")
        .select("id, flow_name, status, is_dry_run, step_count, duration_ms, started_at")
        .order("started_at", { ascending: false })
        .limit(6),
      sb.from("staff_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("staff_reimbursements").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("staff_ewa_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    ]);

    const team = (teamProfilesRes.data ?? []) as Array<{
      user_id: string;
      employee_code: string;
      full_name: string;
      department: string;
      job_title: string;
      availability_status: string;
    }>;
    const openTickets = (openTicketsRes.data ?? []) as Array<{
      id: string;
      ticket_number: string;
      status: string;
      priority: string;
      assigned_to: string | null;
      sla_due_at: string;
      subject: string;
      customer_name: string;
    }>;
    const myTasks = (myTasksRes.data ?? []) as Array<{
      id: string;
      task_number: string;
      title: string;
      priority: string;
      status: string;
      assignee_id: string | null;
      due_at: string | null;
    }>;
    const activeJobs = (myJobsRes.data ?? []) as Array<{
      id: string;
      order_id: string;
      operator_id: string;
      status: string;
      deadline_at: string | null;
    }>;
    const monthAtt = (recentAttendanceRes.data ?? []) as Array<{
      user_id: string;
      late_minutes: number;
      overtime_minutes: number;
    }>;

    // Hitung Burnout Radar & Workload per karyawan dari data operasional nyata
    const burnoutRadar = team.map((member) => {
      const assignedTickets = openTickets.filter((t) => t.assigned_to === member.user_id).length;
      const assignedTasks = myTasks.filter((t) => t.assignee_id === member.user_id).length;
      const assignedJobs = activeJobs.filter((j) => j.operator_id === member.user_id).length;
      const attRows = monthAtt.filter((a) => a.user_id === member.user_id);
      const overtimeMinutes = attRows.reduce((s, r) => s + Number(r.overtime_minutes || 0), 0);
      const lateCount = attRows.filter((r) => Number(r.late_minutes || 0) > 10).length;

      const workloadScore = assignedTickets * 12 + assignedTasks * 10 + assignedJobs * 18;
      const overtimeScore = Math.min(40, Math.round(overtimeMinutes / 30));
      const burnoutIndex = Math.min(100, workloadScore + overtimeScore);
      const riskLevel =
        burnoutIndex >= 70 ? "high" : burnoutIndex >= 40 ? "moderate" : "healthy";

      return {
        userId: member.user_id,
        employeeCode: member.employee_code,
        fullName: member.full_name,
        department: member.department,
        jobTitle: member.job_title,
        availabilityStatus: member.availability_status,
        activeTickets: assignedTickets,
        activeTasks: assignedTasks,
        activeJobs: assignedJobs,
        overtimeHours: Number((overtimeMinutes / 60).toFixed(1)),
        lateCount,
        burnoutIndex,
        riskLevel,
      };
    });

    const accruedCommissionIdr = (
      (commissionsRes.data ?? []) as Array<{ commission_idr: number; status: string }>
    )
      .filter((c) => c.status === "accrued")
      .reduce((s, c) => s + Number(c.commission_idr || 0), 0);

    // Bangun AI 15-Second Shift Briefing ringkas berbasis data langsung
    const urgentTickets = openTickets.filter(
      (t) => t.priority === "urgent" || t.priority === "high" || t.status === "escalated",
    ).length;
    const latestHandover = (handoversRes.data ?? [])[0] as
      | { shift_label?: string; summary?: string }
      | undefined;
    const briefingPoints = [
      `${openTickets.length} tiket CS aktif (${urgentTickets} prioritas tinggi/eskalasi) dan ${myTasks.length} tugas tim menunggu tindak lanjut.`,
      `${activeJobs.length} order jasa operator sedang berjalan dan ${team.filter((t) => t.availability_status === "online").length} dari ${team.length} karyawan sedang Online Shift.`,
      latestHandover?.summary
        ? `Handover terakhir (${latestHandover.shift_label ?? "Shift"}): ${latestHandover.summary.slice(0, 140)}`
        : "Belum ada catatan handover shift terbaru. Pastikan mengisi handover sebelum Clock-Out.",
    ];

    return {
      today,
      periodMonth,
      profile,
      canManageHr: access.isSuperAdmin || access.permissions.includes("staff.hr.manage"),
      canApprove: access.isSuperAdmin || access.permissions.includes("staff.approvals.manage"),
      todayAttendance: todayAttRes.data ?? null,
      kpis: {
        onlineStaff: team.filter((t) => t.availability_status === "online").length,
        totalActiveStaff: team.length,
        openTickets: openTickets.length,
        openTasks: myTasks.length,
        activeOperatorJobs: activeJobs.length,
        pendingApprovals:
          Number(pendingLeavesRes.count ?? 0) +
          Number(pendingReimbsRes.count ?? 0) +
          Number(pendingEwaRes.count ?? 0),
        accruedCommissionIdr,
      },
      briefingPoints,
      burnoutRadar,
      announcements: announcementsRes.data ?? [],
      recentHandovers: handoversRes.data ?? [],
      openTickets: openTickets.slice(0, 6),
      openTasks: myTasks.slice(0, 6),
      recentFlowRuns: recentFlowRunsRes.data ?? [],
    };
  });

/* ============================================================================
 * 2. Live Attendance, Availability, Shifts & Shift Handovers
 * ========================================================================== */

export const staffClockIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        workMode: z.enum(["wfo", "wfh", "hybrid"]).default("wfh"),
      })
      .strict()
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const today = getCurrentJakartaDate();
    const nowIso = new Date().toISOString();

    // Cek jadwal shift hari ini untuk hitung keterlambatan objektif
    const { data: shift } = await sb
      .from("staff_shifts")
      .select("start_time")
      .eq("user_id", ctx.userId)
      .eq("shift_date", today)
      .order("start_time", { ascending: true })
      .limit(1)
      .maybeSingle();

    let lateMinutes = 0;
    if (shift?.start_time) {
      const jakartaTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date());
      const [ch, cm] = jakartaTime.split(":").map(Number);
      const [sh, sm] = String(shift.start_time).split(":").map(Number);
      const diff = ch * 60 + cm - (sh * 60 + sm);
      if (diff > 10) lateMinutes = Math.min(720, diff);
    }

    const { data: row, error } = await sb
      .from("staff_attendance")
      .upsert(
        {
          user_id: ctx.userId,
          work_date: today,
          clock_in_at: nowIso,
          work_mode: data.workMode,
          late_minutes: lateMinutes,
          status: lateMinutes > 0 ? "late" : "present",
          updated_at: nowIso,
        },
        { onConflict: "user_id,work_date" },
      )
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mencatat Clock-In." };

    await sb
      .from("staff_profiles")
      .update({ availability_status: "online", updated_at: nowIso })
      .eq("user_id", ctx.userId);

    await writeAudit(ctx, {
      action: "staff.attendance.clock_in",
      entityType: "staff_attendance",
      entityId: row.id,
      after: { work_date: today, work_mode: data.workMode, late_minutes: lateMinutes },
    });

    return { ok: true as const, attendance: row };
  });

export const staffClockOut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        dailySummary: z.string().trim().max(800).optional(),
        overtimeMinutes: z.number().int().min(0).max(720).optional(),
      })
      .strict()
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const today = getCurrentJakartaDate();
    const nowIso = new Date().toISOString();

    const { data: row, error } = await sb
      .from("staff_attendance")
      .update({
        clock_out_at: nowIso,
        daily_summary: data.dailySummary?.trim() || null,
        overtime_minutes: data.overtimeMinutes ?? 0,
        updated_at: nowIso,
      })
      .eq("user_id", ctx.userId)
      .eq("work_date", today)
      .select("*")
      .maybeSingle();

    if (error || !row) {
      return { ok: false as const, error: "Lakukan Clock-In terlebih dahulu sebelum Clock-Out." };
    }

    await sb
      .from("staff_profiles")
      .update({ availability_status: "offline", updated_at: nowIso })
      .eq("user_id", ctx.userId);

    await writeAudit(ctx, {
      action: "staff.attendance.clock_out",
      entityType: "staff_attendance",
      entityId: row.id,
      after: { work_date: today, overtime_minutes: data.overtimeMinutes ?? 0 },
    });

    return { ok: true as const, attendance: row };
  });

export const updateStaffAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        status: z.enum(["online", "break", "busy", "offline"]),
        note: z.string().trim().max(160).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { error } = await sb
      .from("staff_profiles")
      .update({
        availability_status: data.status,
        availability_note: data.note ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", ctx.userId);

    if (error) return { ok: false as const, error: "Gagal mengubah status ketersediaan." };
    return { ok: true as const, status: data.status };
  });

export const listStaffAttendanceWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const canManageShifts = access.isSuperAdmin || access.permissions.includes("staff.shifts.manage");
    const canApprove = access.isSuperAdmin || access.permissions.includes("staff.approvals.manage");

    const attQuery = sb
      .from("staff_attendance")
      .select("*")
      .order("work_date", { ascending: false })
      .limit(50);
    if (!canManageShifts) attQuery.eq("user_id", ctx.userId);

    const leavesQuery = sb
      .from("staff_leave_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (!canApprove) leavesQuery.eq("user_id", ctx.userId);

    const reimbsQuery = sb
      .from("staff_reimbursements")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (!canApprove) reimbsQuery.eq("user_id", ctx.userId);

    const [attRes, shiftsRes, handoversRes, leavesRes, reimbsRes, staffRes] = await Promise.all([
      attQuery,
      sb.from("staff_shifts").select("*").order("shift_date", { ascending: false }).limit(50),
      sb.from("staff_shift_handovers").select("*").order("created_at", { ascending: false }).limit(20),
      leavesQuery,
      reimbsQuery,
      sb
        .from("staff_profiles")
        .select("user_id, employee_code, full_name, department, availability_status")
        .eq("status", "active"),
    ]);

    return {
      canManageShifts,
      canApprove,
      attendance: attRes.data ?? [],
      shifts: shiftsRes.data ?? [],
      handovers: handoversRes.data ?? [],
      leaves: leavesRes.data ?? [],
      reimbursements: reimbsRes.data ?? [],
      staffList: staffRes.data ?? [],
    };
  });

export const createStaffShift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        shiftName: z.string().trim().min(2).max(60),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        workMode: z.enum(["wfo", "wfh", "hybrid"]),
        department: z.string().trim().min(2).max(40),
        notes: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.shifts.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: row, error } = await sb
      .from("staff_shifts")
      .insert({
        user_id: data.userId,
        shift_date: data.shiftDate,
        shift_name: data.shiftName,
        start_time: data.startTime,
        end_time: data.endTime,
        work_mode: data.workMode,
        department: data.department,
        notes: data.notes ?? null,
        created_by: ctx.userId,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Jadwal shift gagal disimpan (mungkin bentrok)." };
    return { ok: true as const, shift: row };
  });

export const createShiftHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        department: z.string().trim().min(2).max(40),
        shiftLabel: z.string().trim().min(2).max(80),
        summary: z.string().trim().min(5).max(2000),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: handover, error } = await sb
      .from("staff_shift_handovers")
      .insert({
        from_user_id: ctx.userId,
        department: data.department,
        shift_label: data.shiftLabel,
        summary: data.summary,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal menyimpan catatan handover." };

    // Otomatis posting juga ke channel `#handover-shift` agar seluruh tim melihat real-time
    const { data: ch } = await sb
      .from("staff_channels")
      .select("id")
      .eq("slug", "handover-shift")
      .maybeSingle();
    if (ch?.id) {
      await sb.from("staff_channel_messages").insert({
        channel_id: ch.id,
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        sender_role: profile.department,
        message_type: "smart_card",
        body: `[Handover ${data.shiftLabel}] ${data.summary}`,
        metadata_json: { kind: "shift_handover", handoverId: handover.id, department: data.department },
      });
    }

    return { ok: true as const, handover };
  });

/* ============================================================================
 * 3. Approval Hub: Leave, Overtime, Reimbursement, EbryFlex EWA
 * ========================================================================== */

export const submitLeaveRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestType: z.enum(["annual", "sick", "permit", "overtime"]),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        overtimeHours: z.number().min(0).max(40).default(0),
        reason: z.string().trim().min(3).max(600),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: row, error } = await sb
      .from("staff_leave_requests")
      .insert({
        user_id: ctx.userId,
        request_type: data.requestType,
        start_date: data.startDate,
        end_date: data.endDate,
        overtime_hours: data.overtimeHours,
        reason: data.reason,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mengirim pengajuan cuti/lembur." };

    // Kirim kartu approval interaktif ke `#umum` agar Supervisor bisa klik Setuju/Tolak langsung dari chat!
    const { data: ch } = await sb.from("staff_channels").select("id").eq("slug", "umum").maybeSingle();
    if (ch?.id) {
      await sb.from("staff_channel_messages").insert({
        channel_id: ch.id,
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        sender_role: profile.department,
        message_type: "approval_card",
        body: `Pengajuan ${data.requestType.toUpperCase()} (${data.startDate} s.d. ${data.endDate}): ${data.reason}`,
        metadata_json: {
          approvalKind: "leave",
          targetId: row.id,
          requesterId: ctx.userId,
          status: "pending",
        },
      });
    }

    return { ok: true as const, request: row };
  });

export const reviewLeaveRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        note: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.approvals.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("staff_review_leave_request", {
      _request_id: data.requestId,
      _reviewer_id: ctx.userId,
      _decision: data.decision,
      _note: data.note ?? null,
    });
    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal memproses pengajuan.") };
    }
    await writeAudit(ctx, {
      action: `staff.leave.${data.decision}`,
      entityType: "staff_leave_requests",
      entityId: data.requestId,
      after: res,
    });
    return { ok: true as const, result: res };
  });

export const submitReimbursement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        category: z.enum(["internet", "transport", "software", "operations", "client_meeting", "other"]),
        title: z.string().trim().min(3).max(140),
        amountIdr: z.number().int().min(1000).max(100_000_000),
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        note: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: row, error } = await sb
      .from("staff_reimbursements")
      .insert({
        user_id: ctx.userId,
        category: data.category,
        title: data.title,
        amount_idr: data.amountIdr,
        expense_date: data.expenseDate,
        note: data.note ?? null,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mengajukan reimbursement." };

    const { data: ch } = await sb
      .from("staff_channels")
      .select("id")
      .eq("slug", "finance-ops")
      .maybeSingle();
    if (ch?.id) {
      await sb.from("staff_channel_messages").insert({
        channel_id: ch.id,
        sender_id: ctx.userId,
        sender_name: profile.full_name,
        sender_role: profile.department,
        message_type: "approval_card",
        body: `Reimbursement ${data.title} (Rp ${data.amountIdr.toLocaleString("id-ID")})`,
        metadata_json: {
          approvalKind: "reimbursement",
          targetId: row.id,
          requesterId: ctx.userId,
          amountIdr: data.amountIdr,
          status: "pending",
        },
      });
    }

    return { ok: true as const, reimbursement: row };
  });

export const reviewReimbursement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        reimbursementId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        note: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.approvals.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("staff_review_reimbursement", {
      _reimb_id: data.reimbursementId,
      _reviewer_id: ctx.userId,
      _decision: data.decision,
      _note: data.note ?? null,
    });
    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal memproses klaim.") };
    }
    await writeAudit(ctx, {
      action: `staff.reimbursement.${data.decision}`,
      entityType: "staff_reimbursements",
      entityId: data.reimbursementId,
      after: res,
    });
    return { ok: true as const, result: res };
  });

/* ============================================================================
 * 4. Directory, HR Onboarding, Assets & 1-Click Offboarding Kill-Switch
 * ========================================================================== */

export const listStaffDirectoryWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.directory.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const canManageHr = access.isSuperAdmin || access.permissions.includes("staff.hr.manage");

    const [profilesRes, rolesRes, assetsRes, offboardRes, allUsersRes] = await Promise.all([
      sb
        .from("staff_profiles")
        .select(
          "user_id, employee_code, full_name, department, job_title, employment_type, status, manager_user_id, ptkp_status, base_salary_idr, fixed_allowance_idr, commission_rate_bps, bpjs_kes_active, bpjs_tk_active, availability_status, availability_note, bank_name, bank_account_masked, bank_holder_name, joined_at, offboarded_at",
        )
        .order("status", { ascending: true })
        .order("full_name", { ascending: true }),
      sb.from("user_roles").select("user_id, role"),
      sb.from("staff_assets").select("*").order("created_at", { ascending: false }),
      canManageHr
        ? sb.from("staff_offboarding_logs").select("*").order("created_at", { ascending: false }).limit(20)
        : Promise.resolve({ data: [] }),
      canManageHr
        ? sb.from("profiles").select("id, full_name").order("created_at", { ascending: false }).limit(80)
        : Promise.resolve({ data: [] }),
    ]);

    const rolesByUser = new Map<string, string[]>();
    for (const r of (rolesRes.data ?? []) as Array<{ user_id: string; role: string }>) {
      const list = rolesByUser.get(r.user_id) ?? [];
      list.push(r.role);
      rolesByUser.set(r.user_id, list);
    }

    const staff = ((profilesRes.data ?? []) as Array<Record<string, any>>).map((row) => {
      const uid = String(row.user_id);
      const isSelf = uid === ctx.userId;
      return {
        user_id: uid,
        employee_code: String(row.employee_code ?? ""),
        full_name: String(row.full_name ?? "Staf"),
        department: String(row.department ?? "operations"),
        job_title: String(row.job_title ?? "Staf"),
        employment_type: String(row.employment_type ?? "full_time"),
        status: String(row.status ?? "active"),
        ptkp_status: String(row.ptkp_status ?? "TK/0"),
        availability_status: String(row.availability_status ?? "offline"),
        bank_account_masked: row.bank_account_masked ? String(row.bank_account_masked) : null,
        // Masking data gaji karyawan lain untuk non-HR (prinsip UU PDP)
        base_salary_idr: canManageHr || isSelf ? Number(row.base_salary_idr ?? 0) : null,
        fixed_allowance_idr: canManageHr || isSelf ? Number(row.fixed_allowance_idr ?? 0) : null,
        roles: rolesByUser.get(uid) ?? [],
      };
    });

    return {
      canManageHr,
      staff,
      assets: assetsRes.data ?? [],
      offboardingLogs: offboardRes.data ?? [],
      candidateUsers: allUsersRes.data ?? [],
    };
  });

export const upsertStaffProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        employeeCode: z.string().trim().regex(/^EMP-[0-9A-Z]{3,16}$/),
        fullName: z.string().trim().min(2).max(120),
        department: z.enum([
          "operations",
          "customer_support",
          "finance",
          "marketplace_ops",
          "engineering",
          "growth",
          "executive",
        ]),
        jobTitle: z.string().trim().min(2).max(100),
        employmentType: z.enum(["full_time", "part_time", "freelance", "intern"]),
        roleToGrant: z.enum(["operator", "support", "finance", "admin"]).optional(),
        ptkpStatus: z.enum(["TK/0", "TK/1", "TK/2", "TK/3", "K/0", "K/1", "K/2", "K/3"]).default("TK/0"),
        baseSalaryIdr: z.number().int().min(0).max(500_000_000).default(0),
        fixedAllowanceIdr: z.number().int().min(0).max(200_000_000).default(0),
        commissionRateBps: z.number().int().min(0).max(8000).default(1500),
        bpjsKesActive: z.boolean().default(true),
        bpjsTkActive: z.boolean().default(true),
        bankName: z.string().trim().max(60).optional(),
        bankAccountPlain: z.string().trim().max(40).optional(),
        bankHolderName: z.string().trim().max(100).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { encryptSecret } = await import("@/lib/crypto.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.hr.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const patch: Record<string, unknown> = {
      user_id: data.userId,
      employee_code: data.employeeCode,
      full_name: data.fullName,
      department: data.department,
      job_title: data.jobTitle,
      employment_type: data.employmentType,
      status: "active",
      ptkp_status: data.ptkpStatus,
      base_salary_idr: data.baseSalaryIdr,
      fixed_allowance_idr: data.fixedAllowanceIdr,
      commission_rate_bps: data.commissionRateBps,
      bpjs_kes_active: data.bpjsKesActive,
      bpjs_tk_active: data.bpjsTkActive,
      bank_name: data.bankName || null,
      bank_holder_name: data.bankHolderName || null,
      updated_at: new Date().toISOString(),
    };

    if (data.bankAccountPlain && data.bankAccountPlain.replace(/[^\d]/g, "").length >= 6) {
      patch.bank_account_encrypted = encryptSecret(data.bankAccountPlain.trim());
      patch.bank_account_masked = maskBankAccountNumber(data.bankAccountPlain);
    }

    const { data: saved, error } = await sb
      .from("staff_profiles")
      .upsert(patch, { onConflict: "user_id" })
      .select("user_id, employee_code, full_name, department, job_title, status")
      .single();

    if (error) {
      return { ok: false as const, error: "Gagal menyimpan data karyawan (pastikan kode EMP unik)." };
    }

    if (data.roleToGrant) {
      await sb
        .from("user_roles")
        .upsert(
          { user_id: data.userId, role: data.roleToGrant, granted_by: ctx.userId },
          { onConflict: "user_id,role" },
        );
    }

    await writeAudit(ctx, {
      action: "staff.hr.profile_upserted",
      entityType: "staff_profiles",
      entityId: data.userId,
      after: { employeeCode: data.employeeCode, department: data.department, role: data.roleToGrant },
    });

    return { ok: true as const, staff: saved };
  });

export const assignStaffAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        assetCode: z.string().trim().min(2).max(48),
        assetName: z.string().trim().min(2).max(120),
        category: z.enum(["device", "account", "license", "access_card", "other"]),
        serialOrAccount: z.string().trim().max(120).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.hr.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: asset, error } = await sb
      .from("staff_assets")
      .insert({
        user_id: data.userId,
        asset_code: data.assetCode,
        asset_name: data.assetName,
        category: data.category,
        serial_or_account: data.serialOrAccount ?? null,
        created_by: ctx.userId,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mencatat aset inventaris karyawan." };
    return { ok: true as const, asset };
  });

export const executeStaffOffboarding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        targetUserId: z.string().uuid(),
        reason: z.string().trim().min(5).max(400),
        fallbackSupervisorId: z.string().uuid().optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    const { recordSecurityEvent } = await import("@/lib/security-event.server");
    await assertStaffAccess(ctx, "staff.hr.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("staff_offboard_atomic", {
      _target_user_id: data.targetUserId,
      _actor_user_id: ctx.userId,
      _reason: data.reason,
      _fallback_supervisor_id: data.fallbackSupervisorId ?? ctx.userId,
    });

    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal mengeksekusi offboarding.") };
    }

    // Cabut sesi refresh token aktif target di Supabase Auth (Kill-Switch!)
    try {
      await sb.auth.admin.signOut(data.targetUserId, "global");
    } catch {
      // Tetap lanjut karena role & status offboarded sudah terkunci di DB
    }

    await Promise.all([
      writeAudit(ctx, {
        action: "staff.offboarding.kill_switch",
        entityType: "staff_profiles",
        entityId: data.targetUserId,
        after: res,
        reason: data.reason,
      }),
      recordSecurityEvent({
        eventType: "staff_offboarding_executed",
        severity: "HIGH",
        category: "security_violation",
        actorUserId: ctx.userId,
        actorRole: "hr_manager",
        endpoint: "staff:offboarding",
        statusCode: 200,
        reasonCode: "STAFF_OFFBOARDED_KILL_SWITCH",
        sourceSystem: "server_fn",
        metadata: { targetUserId: data.targetUserId, ...res },
      }),
    ]);

    return { ok: true as const, summary: res };
  });

/* ============================================================================
 * 5. Payroll Engine ID (PPh 21 TER + BPJS), Commission Sync & EbryFlex EWA
 * ========================================================================== */

export const listStaffPayrollWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access, profile } = await assertStaffAccess(ctx, "staff.payroll.view_own");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const canManagePayroll =
      access.isSuperAdmin || access.permissions.includes("staff.payroll.manage");
    const canApprovePayroll =
      access.isSuperAdmin || access.permissions.includes("staff.payroll.approve");
    const periodMonth = getCurrentJakartaPeriodMonth();

    const payslipsQuery = sb
      .from("staff_payslips")
      .select("*")
      .order("period_month", { ascending: false })
      .limit(60);
    if (!canManagePayroll) payslipsQuery.eq("user_id", ctx.userId);

    const commissionsQuery = sb
      .from("staff_commission_ledger")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (!canManagePayroll) commissionsQuery.eq("staff_user_id", ctx.userId);

    const ewaQuery = sb
      .from("staff_ewa_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (!canManagePayroll) ewaQuery.eq("user_id", ctx.userId);

    const [runsRes, payslipsRes, commRes, ewaRes, staffNamesRes] = await Promise.all([
      canManagePayroll
        ? sb.from("staff_payroll_runs").select("*").order("period_month", { ascending: false }).limit(12)
        : Promise.resolve({ data: [] }),
      payslipsQuery,
      commissionsQuery,
      ewaQuery,
      sb.from("staff_profiles").select("user_id, employee_code, full_name, department"),
    ]);

    // Hitung plafon aman EbryFlex (EWA) milik sendiri di server: 50% gaji pokok pro-rata + 100% komisi accrued
    const dayOfMonth = Number(getCurrentJakartaDate().slice(8, 10)) || 15;
    const proRataEarned = Math.round(((profile.base_salary_idr + profile.fixed_allowance_idr) * Math.min(dayOfMonth, 30)) / 30);
    const myAccruedComm = ((commRes.data ?? []) as Array<{ staff_user_id: string; status: string; commission_idr: number }>)
      .filter((c) => c.staff_user_id === ctx.userId && c.status === "accrued")
      .reduce((s, c) => s + Number(c.commission_idr || 0), 0);
    const alreadyRequestedEwa = ((ewaRes.data ?? []) as Array<{ user_id: string; period_month: string; status: string; amount_idr: number }>)
      .filter(
        (e) =>
          e.user_id === ctx.userId &&
          e.period_month === periodMonth &&
          ["pending", "approved", "disbursed"].includes(e.status),
      )
      .reduce((s, e) => s + Number(e.amount_idr || 0), 0);

    const myEligibleEwaCapIdr = Math.max(
      0,
      Math.round(proRataEarned * 0.5) + myAccruedComm - alreadyRequestedEwa,
    );

    return {
      periodMonth,
      canManagePayroll,
      canApprovePayroll,
      myEligibleEwaCapIdr,
      myAccruedCommissionIdr: myAccruedComm,
      payrollRuns: runsRes.data ?? [],
      payslips: payslipsRes.data ?? [],
      commissions: commRes.data ?? [],
      ewaRequests: ewaRes.data ?? [],
      staffList: staffNamesRes.data ?? [],
    };
  });

export const syncOperatorCommissionsFromOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.payroll.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: completedAssignments } = await sb
      .from("operator_assignments")
      .select("order_id, operator_id, orders!inner(order_number, total_amount, status)")
      .eq("status", "completed")
      .limit(100);

    const { data: staffRows } = await sb
      .from("staff_profiles")
      .select("user_id, commission_rate_bps");
    const rateByUser = new Map<string, number>();
    for (const s of (staffRows ?? []) as Array<{ user_id: string; commission_rate_bps: number }>) {
      rateByUser.set(s.user_id, Number(s.commission_rate_bps ?? 1500));
    }

    let synced = 0;
    for (const row of (completedAssignments ?? []) as Array<{
      order_id: string;
      operator_id: string;
      orders?: { order_number?: string; total_amount?: number; status?: string };
    }>) {
      if (!row.order_id || !row.operator_id) continue;
      const orderAmount = Math.max(0, Math.round(Number(row.orders?.total_amount ?? 0)));
      if (orderAmount <= 0) continue;
      const rateBps = rateByUser.get(row.operator_id) ?? 1500;
      const commissionIdr = Math.round((orderAmount * rateBps) / 10_000);
      const { error } = await sb.from("staff_commission_ledger").upsert(
        {
          staff_user_id: row.operator_id,
          order_id: row.order_id,
          order_number: row.orders?.order_number ?? row.order_id.slice(0, 8),
          service_title: "Order Jasa Selesai",
          order_amount_idr: orderAmount,
          commission_rate_bps: rateBps,
          commission_idr: commissionIdr,
          status: "accrued",
        },
        { onConflict: "order_id,staff_user_id", ignoreDuplicates: true },
      );
      if (!error) synced += 1;
    }

    return { ok: true as const, synced };
  });

export const generateMonthlyPayrollRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        periodMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.payroll.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: existingRun } = await sb
      .from("staff_payroll_runs")
      .select("id, status")
      .eq("period_month", data.periodMonth)
      .maybeSingle();

    if (existingRun?.status === "paid") {
      return {
        ok: false as const,
        error: `Payroll periode ${data.periodMonth} sudah berstatus Lunas dan terkunci.`,
      };
    }

    const [staffRes, commRes, reimbRes, ewaRes, leaveOtRes] = await Promise.all([
      sb.from("staff_profiles").select("*").eq("status", "active"),
      sb.from("staff_commission_ledger").select("*").eq("status", "accrued"),
      sb.from("staff_reimbursements").select("*").eq("status", "approved").is("payroll_run_id", null),
      sb
        .from("staff_ewa_requests")
        .select("*")
        .eq("period_month", data.periodMonth)
        .in("status", ["approved", "disbursed"]),
      sb
        .from("staff_leave_requests")
        .select("user_id, overtime_hours, start_date")
        .eq("request_type", "overtime")
        .eq("status", "approved")
        .like("start_date", `${data.periodMonth}%`),
    ]);

    const activeStaff = (staffRes.data ?? []) as Array<{
      user_id: string;
      ptkp_status: PtkpStatus;
      base_salary_idr: number;
      fixed_allowance_idr: number;
      bpjs_kes_active: boolean;
      bpjs_tk_active: boolean;
    }>;

    let totalGross = 0;
    let totalPph21 = 0;
    let totalBpjsEmp = 0;
    let totalBpjsEr = 0;
    let totalComm = 0;
    let totalReimb = 0;
    let totalEwa = 0;
    let totalNet = 0;

    const slipPayloads: Array<Record<string, unknown>> = [];

    for (const s of activeStaff) {
      const myComm = ((commRes.data ?? []) as Array<{ staff_user_id: string; commission_idr: number }>)
        .filter((c) => c.staff_user_id === s.user_id)
        .reduce((sum, c) => sum + Number(c.commission_idr || 0), 0);
      const myReimb = ((reimbRes.data ?? []) as Array<{ user_id: string; amount_idr: number }>)
        .filter((r) => r.user_id === s.user_id)
        .reduce((sum, r) => sum + Number(r.amount_idr || 0), 0);
      const myEwa = ((ewaRes.data ?? []) as Array<{ user_id: string; amount_idr: number }>)
        .filter((e) => e.user_id === s.user_id)
        .reduce((sum, e) => sum + Number(e.amount_idr || 0), 0);
      const myOtHours = ((leaveOtRes.data ?? []) as Array<{ user_id: string; overtime_hours: number }>)
        .filter((l) => l.user_id === s.user_id)
        .reduce((sum, l) => sum + Number(l.overtime_hours || 0), 0);

      const calc = calculateIndonesianMonthlyPayroll({
        ptkpStatus: s.ptkp_status || "TK/0",
        baseSalaryIdr: Number(s.base_salary_idr || 0),
        fixedAllowanceIdr: Number(s.fixed_allowance_idr || 0),
        overtimeHours: myOtHours,
        commissionIdr: myComm,
        reimbursementIdr: myReimb,
        ewaDeductionIdr: myEwa,
        bpjsKesActive: Boolean(s.bpjs_kes_active),
        bpjsTkActive: Boolean(s.bpjs_tk_active),
      });

      totalGross += calc.grossIdr;
      totalPph21 += calc.pph21Idr;
      totalBpjsEmp += calc.bpjsKesEmployeeIdr + calc.bpjsTkEmployeeIdr;
      totalBpjsEr += calc.bpjsKesEmployerIdr + calc.bpjsTkEmployerIdr;
      totalComm += calc.commissionIdr;
      totalReimb += calc.reimbursementIdr;
      totalEwa += calc.ewaDeductionIdr;
      totalNet += calc.netPayIdr;

      slipPayloads.push({
        user_id: s.user_id,
        period_month: data.periodMonth,
        ptkp_status: s.ptkp_status || "TK/0",
        ter_category: calc.terCategory,
        ter_rate_bps: calc.terRateBps,
        base_salary_idr: calc.baseSalaryIdr,
        fixed_allowance_idr: calc.fixedAllowanceIdr,
        overtime_idr: calc.overtimeIdr,
        commission_idr: calc.commissionIdr,
        reimbursement_idr: calc.reimbursementIdr,
        bpjs_employer_taxable_idr: calc.bpjsEmployerTaxableIdr,
        gross_idr: calc.grossIdr,
        pph21_idr: calc.pph21Idr,
        bpjs_kes_employee_idr: calc.bpjsKesEmployeeIdr,
        bpjs_tk_employee_idr: calc.bpjsTkEmployeeIdr,
        bpjs_kes_employer_idr: calc.bpjsKesEmployerIdr,
        bpjs_tk_employer_idr: calc.bpjsTkEmployerIdr,
        ewa_deduction_idr: calc.ewaDeductionIdr,
        other_deduction_idr: 0,
        net_pay_idr: calc.netPayIdr,
        breakdown_json: calc,
        status: "draft",
      });
    }

    const { data: run, error: runErr } = await sb
      .from("staff_payroll_runs")
      .upsert(
        {
          period_month: data.periodMonth,
          status: "pending_approval",
          total_gross_idr: totalGross,
          total_pph21_idr: totalPph21,
          total_bpjs_employee_idr: totalBpjsEmp,
          total_bpjs_employer_idr: totalBpjsEr,
          total_commission_idr: totalComm,
          total_reimbursement_idr: totalReimb,
          total_ewa_deduction_idr: totalEwa,
          total_net_idr: totalNet,
          employee_count: activeStaff.length,
          created_by: ctx.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "period_month" },
      )
      .select("*")
      .single();

    if (runErr || !run) return { ok: false as const, error: "Gagal membuat draf payroll." };

    for (const slip of slipPayloads) {
      await sb
        .from("staff_payslips")
        .upsert({ ...slip, payroll_run_id: run.id }, { onConflict: "period_month,user_id" });
    }

    await writeAudit(ctx, {
      action: "staff.payroll.generated",
      entityType: "staff_payroll_runs",
      entityId: run.id,
      after: { periodMonth: data.periodMonth, employeeCount: activeStaff.length, totalNet },
    });

    return { ok: true as const, payrollRun: run };
  });

export const finalizeAndPostPayrollToOpex = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ payrollRunId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    await assertStaffAccess(ctx, "staff.payroll.approve");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("staff_post_payroll_to_opex", {
      _payroll_run_id: data.payrollRunId,
      _actor_user_id: ctx.userId,
    });

    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal memfinalisasi payroll.") };
    }

    await writeAudit(ctx, {
      action: "staff.payroll.finalized_and_posted_opex",
      entityType: "staff_payroll_runs",
      entityId: data.payrollRunId,
      after: res,
    });

    return { ok: true as const, result: res };
  });

export const submitEwaRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        amountIdr: z.number().int().min(50_000).max(50_000_000),
        sourceType: z.enum(["commission", "earned_wage"]).default("earned_wage"),
        reason: z.string().trim().min(3).max(400),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { profile } = await assertStaffAccess(ctx, "staff.payroll.view_own");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const periodMonth = getCurrentJakartaPeriodMonth();
    const dayOfMonth = Number(getCurrentJakartaDate().slice(8, 10)) || 15;
    const proRataEarned = Math.round(
      ((profile.base_salary_idr + profile.fixed_allowance_idr) * Math.min(dayOfMonth, 30)) / 30,
    );

    const [commRes, existingEwaRes] = await Promise.all([
      sb
        .from("staff_commission_ledger")
        .select("commission_idr")
        .eq("staff_user_id", ctx.userId)
        .eq("status", "accrued"),
      sb
        .from("staff_ewa_requests")
        .select("amount_idr")
        .eq("user_id", ctx.userId)
        .eq("period_month", periodMonth)
        .in("status", ["pending", "approved", "disbursed"]),
    ]);

    const accruedComm = ((commRes.data ?? []) as Array<{ commission_idr: number }>).reduce(
      (s, c) => s + Number(c.commission_idr || 0),
      0,
    );
    const usedEwa = ((existingEwaRes.data ?? []) as Array<{ amount_idr: number }>).reduce(
      (s, e) => s + Number(e.amount_idr || 0),
      0,
    );

    const eligibleCap = Math.max(0, Math.round(proRataEarned * 0.5) + accruedComm - usedEwa);
    if (data.amountIdr > eligibleCap) {
      return {
        ok: false as const,
        error: `Nominal melebihi batas aman EbryFlex Anda saat ini (maks Rp ${eligibleCap.toLocaleString("id-ID")}).`,
      };
    }

    const { data: row, error } = await sb
      .from("staff_ewa_requests")
      .insert({
        user_id: ctx.userId,
        period_month: periodMonth,
        amount_idr: data.amountIdr,
        eligible_cap_idr: eligibleCap,
        source_type: data.sourceType,
        reason: data.reason,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal mengirim pengajuan EbryFlex." };
    return { ok: true as const, request: row };
  });

export const reviewEwaRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        ewaId: z.string().uuid(),
        decision: z.enum(["approved", "rejected", "disbursed"]),
        note: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.payroll.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: res, error } = await sb.rpc("staff_review_ewa_request", {
      _ewa_id: data.ewaId,
      _reviewer_id: ctx.userId,
      _decision: data.decision,
      _note: data.note ?? null,
    });
    if (error || !res?.ok) {
      return { ok: false as const, error: String(res?.error ?? "Gagal memproses EbryFlex.") };
    }
    return { ok: true as const, result: res };
  });

/* ============================================================================
 * 6. EbrySign Digital Contracts (SHA-256 + Audit Trail)
 * ========================================================================== */

export const listStaffContractsWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const canManage = access.isSuperAdmin || access.permissions.includes("staff.contracts.manage");
    const q = sb.from("staff_contracts").select("*").order("created_at", { ascending: false }).limit(50);
    if (!canManage) q.eq("user_id", ctx.userId);

    const [contractsRes, staffRes] = await Promise.all([
      q,
      sb.from("staff_profiles").select("user_id, employee_code, full_name, department, job_title"),
    ]);

    return {
      canManage,
      contracts: contractsRes.data ?? [],
      staffList: staffRes.data ?? [],
    };
  });

export const createStaffContract = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        contractType: z.enum(["pkwt", "pkwtt", "freelance", "nda", "sp"]),
        title: z.string().trim().min(3).max(160),
        bodyMarkdown: z.string().trim().min(10).max(40_000),
        validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.contracts.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const contractNumber = `EBRY-${data.contractType.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const docHash = createHash("sha256")
      .update(`${contractNumber}|${data.userId}|${data.title}|${data.bodyMarkdown}`)
      .digest("hex");

    const { data: contract, error } = await sb
      .from("staff_contracts")
      .insert({
        user_id: data.userId,
        contract_number: contractNumber,
        contract_type: data.contractType,
        title: data.title,
        body_markdown: data.bodyMarkdown,
        document_sha256: docHash,
        status: "sent",
        valid_from: data.validFrom ?? null,
        valid_until: data.validUntil ?? null,
        created_by: ctx.userId,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal membuat dokumen kontrak." };
    return { ok: true as const, contract };
  });

export const signStaffContract = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        contractId: z.string().uuid(),
        typedSignatureName: z.string().trim().min(2).max(120),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { writeAudit } = await import("@/lib/authz.server");
    const { hashUserAgent } = await import("@/lib/admin-portal.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: contract } = await sb
      .from("staff_contracts")
      .select("*")
      .eq("id", data.contractId)
      .maybeSingle();

    if (!contract || contract.user_id !== ctx.userId) {
      return { ok: false as const, error: "Kontrak tidak ditemukan atau bukan milik Anda." };
    }
    if (contract.status === "signed") {
      return { ok: false as const, error: "Dokumen ini sudah ditandatangani." };
    }

    let ip = "unknown";
    let ua = "";
    try {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const { clientIpFrom } = await import("@/lib/client-ip.server");
      ip = clientIpFrom((n) => getRequestHeader(n)) ?? "unknown";
      ua = getRequestHeader("user-agent") ?? "";
    } catch {
      // abaikan
    }

    const signedAt = new Date().toISOString();
    const signatureHash = createHash("sha256")
      .update(`${contract.document_sha256}|${ctx.userId}|${data.typedSignatureName}|${signedAt}`)
      .digest("hex");

    const { data: updated, error } = await sb
      .from("staff_contracts")
      .update({
        status: "signed",
        signed_at: signedAt,
        signer_name: data.typedSignatureName,
        signature_hash: signatureHash,
        signature_ip: ip,
        signature_ua_hash: hashUserAgent(ua),
        updated_at: signedAt,
      })
      .eq("id", data.contractId)
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal menandatangani dokumen." };

    await writeAudit(ctx, {
      action: "staff.contract.signed",
      entityType: "staff_contracts",
      entityId: data.contractId,
      after: { contractNumber: contract.contract_number, signatureHash },
    });

    return { ok: true as const, contract: updated };
  });

/* ============================================================================
 * 7. Upgraded Tasks Board (Manual Create + Assign) & Operator Desk
 * ========================================================================== */

export const listStaffTasksWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    const { access } = await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const [tasksRes, jobsRes, staffRes] = await Promise.all([
      sb
        .from("admin_tasks")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80),
      sb
        .from("operator_assignments")
        .select("id, order_id, operator_id, status, deadline_at, assigned_at, internal_note, orders(order_number, total_amount, status)")
        .order("assigned_at", { ascending: false })
        .limit(50),
      sb
        .from("staff_profiles")
        .select("user_id, employee_code, full_name, department, availability_status")
        .eq("status", "active"),
    ]);

    return {
      canAssign: access.isSuperAdmin || access.permissions.includes("tasks.assign") || access.permissions.includes("staff.hr.manage"),
      tasks: tasksRes.data ?? [],
      operatorJobs: jobsRes.data ?? [],
      staffList: staffRes.data ?? [],
    };
  });

export const createStaffTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        title: z.string().trim().min(3).max(160),
        description: z.string().trim().max(1200).optional(),
        priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
        assigneeId: z.string().uuid().optional(),
        dueAt: z.string().max(40).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const taskNumber = `TSK-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const { data: task, error } = await sb
      .from("admin_tasks")
      .insert({
        task_number: taskNumber,
        task_type: "check_transaction",
        source_type: "staff_manual",
        title: data.title,
        description: data.description ?? null,
        priority: data.priority,
        status: data.assigneeId ? "in_progress" : "open",
        assignee_id: data.assigneeId ?? null,
        created_by: ctx.userId,
        due_at: data.dueAt ? new Date(data.dueAt).toISOString() : null,
      })
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal membuat tugas baru." };
    return { ok: true as const, task };
  });

export const updateStaffTaskAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        taskId: z.string().uuid(),
        action: z.enum(["claim", "assign", "complete", "reopen", "cancel"]),
        assigneeId: z.string().uuid().optional(),
        note: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { assertStaffAccess } = await import("./staff-auth.server");
    await assertStaffAccess(ctx, "staff.portal.view");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (data.note) patch.note = data.note;

    if (data.action === "claim") {
      patch.assignee_id = ctx.userId;
      patch.status = "in_progress";
    } else if (data.action === "assign") {
      patch.assignee_id = data.assigneeId ?? null;
      patch.status = data.assigneeId ? "in_progress" : "open";
    } else if (data.action === "complete") {
      patch.status = "completed";
      patch.completed_at = nowIso;
    } else if (data.action === "reopen") {
      patch.status = "open";
      patch.completed_at = null;
    } else if (data.action === "cancel") {
      patch.status = "cancelled";
    }

    const { data: updated, error } = await sb
      .from("admin_tasks")
      .update(patch)
      .eq("id", data.taskId)
      .select("*")
      .single();

    if (error) return { ok: false as const, error: "Gagal memperbarui status tugas." };
    return { ok: true as const, task: updated };
  });
