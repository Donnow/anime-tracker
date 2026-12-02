const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const shanghaiClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const updatedFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

const dateParts = Object.fromEntries(
  dateFormat.formatToParts(new Date()).map(part => [part.type, part.value]),
);

export const today = [dateParts.year, dateParts.month, dateParts.day].join('-');

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

export function dateLabel(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日 ${weekdays[new Date(date).getUTCDay()]}`;
}

export function weekdayText(date: string): string {
  return date === today ? '今天' : weekdays[new Date(date).getUTCDay()];
}

export function shortMonthDay(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}/${day}`;
}

export function formatShanghaiClock(isoTime: string): string {
  return shanghaiClock.format(new Date(isoTime));
}

export function formatUpdatedTimestamp(isoTime: string): string {
  return updatedFormat.format(new Date(isoTime));
}
