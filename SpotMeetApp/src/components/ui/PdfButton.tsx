import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import FormButton from '../forms/FormButton';
import { useMeetingStyles } from '../meetings/meetingStyles';
import { sharePdf } from '../../utils/pdfExport';

interface Props {
  label: string;
  fileName: string;
  /** Builds the HTML only when the button is tapped, with the data on the screen at that moment. */
  html: () => string;
}

/** Button that turns a page into a PDF and opens the sheet to save or send it, with its own loading state and error line. */
export default function PdfButton({ label, fileName, html }: Props) {
  const { styles } = useMeetingStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      if (!(await sharePdf(html(), fileName))) setError('Não foi possível abrir a janela para salvar ou enviar o PDF.');
    } catch {
      setError('Não foi possível gerar o PDF. Tente novamente.');
    } finally {
      busyRef.current = false; setBusy(false);
    }
  };

  return <View>
    <FormButton label={label} icon="document-text-outline" secondary loading={busy} onPress={run} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}
