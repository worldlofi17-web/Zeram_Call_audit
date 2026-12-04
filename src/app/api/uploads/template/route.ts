import ExcelJS from "exceljs";
import { requireApiUser } from "@/lib/auth";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requireApiUser();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Calls", { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = [
      { header: "Recording URL", key: "recording_url", width: 46 },
      { header: "External Call ID", key: "external_call_id", width: 20 },
      { header: "Agent ID", key: "agent_id", width: 14 },
      { header: "Agent Name", key: "agent_name", width: 22 },
      { header: "Customer Phone", key: "customer_phone", width: 18 },
      { header: "Call Date", key: "call_date", width: 14 },
      { header: "Call Time", key: "call_time", width: 12 },
      { header: "Duration", key: "duration", width: 12 },
      { header: "Disposition", key: "disposition", width: 20 },
      { header: "Language", key: "language", width: 12 },
      { header: "Campaign", key: "campaign", width: 20 },
      { header: "Supervisor", key: "supervisor", width: 18 },
      { header: "Team", key: "team", width: 14 },
      { header: "Additional Metadata", key: "additional_metadata", width: 34 },
    ];
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4338CA" } };
    sheet.addRow({
      recording_url: "https://recordings.example.com/sample-call-1001.mp3",
      external_call_id: "CLIENT-CALL-1001",
      agent_id: "AG-001",
      agent_name: "Riya Sharma",
      customer_phone: "+919820011223",
      call_date: new Date().toISOString().slice(0, 10),
      call_time: "14:35",
      duration: 212,
      disposition: "resolved",
      language: "en",
      campaign: "Customer Support",
      supervisor: "M. Kapoor",
      team: "Alpha",
      additional_metadata: "Priority customer",
    });
    sheet.addRow({
      recording_url: "https://recordings.example.com/sample-call-1002.mp3",
      external_call_id: "CLIENT-CALL-1002",
      agent_id: "AG-002",
      agent_name: "Arjun Menon",
      call_date: new Date().toISOString().slice(0, 10),
      call_time: "15:10",
      duration: 345,
      language: "hi",
      campaign: "Customer Support",
      team: "Alpha",
    });
    const notes = workbook.addWorksheet("Instructions");
    notes.columns = [{ width: 120 }];
    notes.addRows([
      ["AuditPulse AI — call upload template"],
      [""],
      ["Recording URL is the only required field and must be a publicly reachable http(s) audio URL."],
      ["Column names are flexible. Uploads auto-map Recording Link, Audio URL, Recording, etc. to Recording URL."],
      ["Leave Language blank (or use 'auto') to let the STT provider detect the language."],
      ["Duplicate detection is client-scoped: external_call_id and recording_url are checked per client."],
      ["Maximum 20,000 rows per file. Split larger files into batches."],
      ["Dates accept YYYY-MM-DD or ISO timestamps. Duration is in seconds."],
    ]);
    notes.getRow(1).font = { bold: true, size: 14 };
    const buffer = await workbook.xlsx.writeBuffer();
    return new Response(Buffer.from(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="auditpulse-call-upload-template.xlsx"',
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
