import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';

/** A4 in points (72 per inch); the library would use the US Letter size. */
const A4 = { width: 595, height: 842 };

/** File name without the characters the file system refuses. */
export function pdfFileName(name: string): string {
  return `${name.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 120) || 'SpotMeet'}.pdf`;
}

/**
 * Prints the HTML to a PDF in the cache and opens the system sheet to save or send it.
 * Returns false when the sheet cannot open: no app to receive the file, or a browser that blocks the new window.
 * On the web there is no file: the browser's print window opens with the page, where it can be saved as PDF.
 */
export async function sharePdf(html: string, fileName: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const page = window.open('', '_blank');
    if (!page) return false;
    page.document.write(html);
    page.document.close();
    page.focus();
    page.print();
    return true;
  }
  if (!(await Sharing.isAvailableAsync())) return false;
  const printed = await Print.printToFileAsync({ html, ...A4 });
  // The library names the file with a random code; the move gives it the name the person sees when saving.
  const file = new File(printed.uri);
  await file.move(new File(Paths.cache, fileName), { overwrite: true });
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: fileName });
  return true;
}
