/** "Chạy buổi sáng / trưa / chiều / tối", by the hour the run starts in Vietnam. Only a name; the Runner may rename later. */
export function freeRunName(startedAt: number): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(new Date(startedAt)));
  const part = hour >= 4 && hour < 11 ? 'sáng' : hour >= 11 && hour < 14 ? 'trưa' : hour >= 14 && hour < 18 ? 'chiều' : 'tối';
  return `Chạy buổi ${part}`;
}
