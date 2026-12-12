// QuoteMaister 2.0 — status types and their labels. Labels only: no project, client or money data in this file,
// so the Worker and Client portals can import it without pulling in owner data.
import { L } from "./i18n";

export type Status = "active" | "upcoming" | "completed";
export type EstimateStatus = "draft" | "sent" | "viewed" | "accepted";
export type GpsState = "verified" | "unverified" | "manual";
export type ShiftStatus = "pending" | "approved" | "paid";
export type ReceiptStatus = "processing" | "accepted" | "review";
export type DocKind = "estimate" | "approved" | "invoice" | "change" | "receipt";
export type DocState = "open" | "approved" | "paid" | "awaiting";

export const estimateStatus: Record<EstimateStatus, { label: string; tone: "gray" | "blue" | "orange" | "green" }> = {
  draft: { label: L("Draft"), tone: "gray" }, sent: { label: L("Sent"), tone: "blue" }, viewed: { label: L("Viewed"), tone: "orange" }, accepted: { label: L("Accepted"), tone: "green" },
};
export const projectStatus: Record<Status, { label: string; tone: "blue" | "orange" | "green" }> = {
  active: { label: L("Active"), tone: "blue" }, upcoming: { label: L("Upcoming"), tone: "orange" }, completed: { label: L("Completed"), tone: "green" },
};
export const gpsLabel: Record<GpsState, { label: string; tone: "green" | "orange" | "gray" }> = {
  verified: { label: L("GPS verified"), tone: "green" }, unverified: { label: L("GPS not confirmed"), tone: "orange" }, manual: { label: L("Entered manually"), tone: "gray" },
};
export const shiftLabel: Record<ShiftStatus, { label: string; tone: "orange" | "blue" | "green" }> = {
  pending: { label: L("Waiting for approval"), tone: "orange" }, approved: { label: L("Approved"), tone: "blue" }, paid: { label: L("Paid"), tone: "green" },
};
export const receiptLabel: Record<ReceiptStatus, { label: string; tone: "blue" | "green" | "orange" }> = {
  processing: { label: L("Processing"), tone: "blue" }, accepted: { label: L("Accepted"), tone: "green" }, review: { label: L("Needs review"), tone: "orange" },
};
export const docKind: Record<DocKind, string> = {
  estimate: L("Estimates"), approved: L("Approved Estimates"), invoice: L("Invoices"), change: L("Change Orders"), receipt: L("Payment Receipts"),
};
export const docState: Record<DocState, { label: string; tone: "blue" | "green" | "orange" }> = {
  open: { label: L("Open"), tone: "blue" }, approved: { label: L("Approved"), tone: "green" }, paid: { label: L("Paid"), tone: "green" }, awaiting: { label: L("Needs your approval"), tone: "orange" },
};
