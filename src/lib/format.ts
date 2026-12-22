export function formatDate(ms: number | null | undefined): string {
  if (!ms) return '-';
  return new Date(ms).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
}

export function formatAgo(ms: number | null | undefined): string {
  if (!ms) return 'belum pernah';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lalu`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lalu`;
  return `${Math.floor(diff / 86_400_000)} hari lalu`;
}

export function formatMoney(amount: number | null | undefined, currency = 'IDR'): string {
  const value = Number(amount ?? 0);
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: currency || 'IDR',
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency || 'IDR'} ${formatNumber(value)}`;
  }
}
