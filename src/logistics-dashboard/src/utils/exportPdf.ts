import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Exports tabular data as a downloadable PDF file with a title, timestamp, and styled table.
 * It is always light, whatever theme the app has.
 */
export function exportTableToPdf(
  title: string,
  headers: string[],
  rows: string[][],
  filename: string,
): void {
  const doc = new jsPDF();

  // Ink on white, so that it prints well. The heading has the yellow of the app.
  const paper = '#FFFFFF';
  const shade = '#F3F5F2';
  const yellow = '#FFC60A';
  const ink = '#17181A';
  const soft = '#474B4C';
  const rule = '#D6DAD5';

  // Background
  doc.setFillColor(paper);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight(), 'F');

  // Title
  doc.setTextColor(ink);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 20);

  // Timestamp
  doc.setTextColor(soft);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 28);

  // Table
  autoTable(doc, {
    startY: 34,
    head: [headers],
    body: rows,
    theme: 'grid',
    styles: {
      fillColor: paper,
      textColor: ink,
      lineColor: rule,
      lineWidth: 0.25,
      fontSize: 9,
      cellPadding: 4,
      font: 'helvetica',
    },
    headStyles: {
      fillColor: yellow,
      textColor: ink,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: shade,
    },
    willDrawPage: (data) => {
      // Fill new pages before their rows are drawn, or the fill would cover them.
      if (data.pageNumber > 1) {
        doc.setFillColor(paper);
        doc.rect(0, 0, doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight(), 'F');
      }
    },
    didDrawPage: (data) => {
      // Footer
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setTextColor(soft);
      doc.setFontSize(8);
      doc.text(
        `Page ${data.pageNumber}`,
        doc.internal.pageSize.getWidth() / 2,
        pageHeight - 10,
        { align: 'center' },
      );
    },
  });

  const safeName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  doc.save(safeName);
}
