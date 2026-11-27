/**
 * Toast variants. The colour and icon of the notification come from this.
 */
export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastPayload {
  id: number;
  title: string;
  message: string;
  variant: ToastVariant;
}

type ToastHandler = (toast: ToastPayload) => void;
type CloseHandler = (id: number) => void;

const hosts = new Set<ToastHandler>();
const closers = new Set<CloseHandler>();
let nextId = 1;

/**
 * The ToastHost registers itself here so that plain functions (outside React
 * components) can raise a notification without needing a hook.
 */
export function registerToastHost(show: ToastHandler, close?: CloseHandler): () => void {
  hosts.add(show);
  if (close) closers.add(close);
  return () => { hosts.delete(show); if (close) closers.delete(close); };
}

/**
 * Every host shows the same toast, so one closed by touch also leaves the
 * others, such as the copy of the root screen under an open sheet.
 */
export function closeToast(id: number): void {
  [...closers].forEach(close => close(id));
}

export function isToastHostMounted(): boolean {
  return hosts.size > 0;
}

/**
 * Infers the variant from the title used by the existing call sites
 * ("Erro", "Sucesso", "Atenção"...), so the 140+ existing calls keep working unchanged.
 */
export function inferVariant(title: string): ToastVariant {
  const t = title.toLowerCase();
  if (t.includes('sucesso') || t.includes('enviad') || t.includes('aprovad') || t.includes('atualizad')) {
    return 'success';
  }
  if (t.includes('erro') || t.includes('falha') || t.includes('inválid') || t.includes('invalid')
      || t.includes('negado') || t.includes('divergente') || t.includes('fraca') || t.includes('não ')) {
    return 'error';
  }
  if (t.includes('atenção') || t.includes('atencao') || t.includes('aviso') || t.includes('confirm')) {
    return 'warning';
  }
  return 'info';
}

export function showToast(title: string, message: string, variant?: ToastVariant): boolean {
  if (!hosts.size) return false;
  const toast = { id: nextId++, title, message, variant: variant || inferVariant(title) };
  [...hosts].forEach(show => show(toast));
  return true;
}
