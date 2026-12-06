'use client';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DayOfWeek } from '@/types/inventory';

export interface RequisitionPdfLine {
  itemName: string;
  category: string;
  unit: string;
  availableStock: number;
  qtyRequested: number;
  qtyWaste: number;
}

export interface RequisitionPdfPayload {
  date: string;
  dayOfWeek: DayOfWeek;
  requestedBy: string;
  notes: string;
  whatsappNumber?: string;
  items: RequisitionPdfLine[];
}

export function normalizeGhanaWhatsApp(raw?: string): string {
  const source =
    (raw || '').trim() || (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '');
  const digits = source.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) {
    return `233${digits.slice(1)}`;
  }
  return digits;
}

export async function generateAndSendRequisitionPdf(
  payload: RequisitionPdfPayload
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const refNo = `UF-REQ-${payload.date.replace(/-/g, '')}-${Math.floor(
    100 + Math.random() * 900
  )}`;

  doc.setFillColor(180, 83, 9);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('URBAN FLAMES — INVENTORY REQUISITION SLIP', 14, 12);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text('Atomic Junction Branch • Stock Request & Waste Log', 14, 19);

  doc.setTextColor(30, 30, 30);
  doc.setFontSize(10);
  doc.text(`Ref No: ${refNo}`, 14, 35);
  doc.text(`Date: ${payload.date} (${payload.dayOfWeek})`, 14, 41);
  doc.text(`Requested By: ${payload.requestedBy}`, 120, 35);
  doc.text(`Total Line Items: ${payload.items.length}`, 120, 41);

  if (payload.notes) {
    doc.setFontSize(9.5);
    doc.text(`Notes: ${payload.notes}`, 14, 48);
  }

  autoTable(doc, {
    startY: payload.notes ? 54 : 48,
    head: [
      [
        '#',
        'Item Description',
        'Category',
        'Avail. Stock',
        'Qty Requested',
        'Waste Logged',
        'Qty Issued',
      ],
    ],
    body: payload.items.map((row, idx) => [
      idx + 1,
      row.itemName,
      row.category,
      `${row.availableStock} ${row.unit}`,
      `${row.qtyRequested} ${row.unit}`,
      `${row.qtyWaste} ${row.unit}`,
      '__________',
    ]),
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [28, 25, 23], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [250, 250, 249] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } })
    .lastAutoTable?.finalY || 120;
  const sigY = Math.min(finalY + 22, 265);

  doc.setFontSize(9.5);
  doc.text('Requested By Sign: ______________________', 14, sigY);
  doc.text('Approved / Issued By: ______________________', 110, sigY);

  const fileName = `UrbanFlames-Requisition-${payload.date}-${payload.dayOfWeek}.pdf`;
  const pdfBlob = doc.output('blob');
  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

  const waPhone = normalizeGhanaWhatsApp(payload.whatsappNumber);
  const summaryText =
    `*URBAN FLAMES REQUISITION (${payload.date} - ${payload.dayOfWeek})*\n` +
    `Ref: ${refNo}\n` +
    `By: ${payload.requestedBy}\n` +
    payload.items
      .map(
        (i, idx) =>
          `${idx + 1}. ${i.itemName}: Req *${i.qtyRequested} ${i.unit}*` +
          (i.qtyWaste > 0 ? ` | Waste: *${i.qtyWaste} ${i.unit}*` : '')
      )
      .join('\n') +
    (payload.notes ? `\nNotes: ${payload.notes}` : '') +
    `\n_(PDF Requisition Slip attached/downloaded: ${fileName})_`;

  if (
    typeof navigator !== 'undefined' &&
    navigator.canShare &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: fileName,
        text: summaryText,
        files: [pdfFile],
      });
      return;
    } catch {
      // Fallback to download + wa.me link
    }
  }

  doc.save(fileName);

  const encodedText = encodeURIComponent(summaryText);
  const waUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;

  window.open(waUrl, '_blank', 'noopener,noreferrer');
}