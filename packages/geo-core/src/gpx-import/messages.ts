/** Vietnamese thousands separator: 1204 -> "1.204". */
export function formatOrdinal(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatMeters(m: number): string {
  return `${formatOrdinal(Math.round(m))} m`;
}

export const messages = {
  fileTooLarge: (bytes: number, max: number) =>
    `File GPX lớn hơn mức cho phép (${(bytes / 1048576).toFixed(1)} MB, tối đa ${(max / 1048576).toFixed(1)} MB).`,
  invalidXml: (reason: string, line?: number) =>
    `File không phải XML hợp lệ${line ? ` (dòng ${formatOrdinal(line)})` : ''}: ${reason}`,
  notGpx: () => 'File không phải GPX: không có thẻ gốc <gpx>.',
  noPoints: () => 'File GPX không có điểm nào (không có trkpt hay rtept).',
  tooFewPoints: (n: number) => `Tuyến cần ít nhất 2 điểm, file chỉ có ${n} điểm.`,
  invalidCoordinate: (index: number, axis: 'vĩ độ' | 'kinh độ', reason: string) =>
    `Điểm thứ ${formatOrdinal(index)} có ${axis} không hợp lệ: ${reason}`,
  invalidElevation: (index: number, raw: string) =>
    `Điểm thứ ${formatOrdinal(index)} có độ cao không hợp lệ: "${raw}" không phải số.`,
  largeStep: (index: number, meters: number, acrossSegments: boolean) =>
    `Bước nhảy bất thường ${formatMeters(meters)} giữa điểm thứ ${formatOrdinal(index - 1)} và điểm thứ ${formatOrdinal(index)}${acrossSegments ? ' (giữa hai đoạn)' : ''}.`,
  timeNotMonotonic: (index: number) =>
    `Thời gian của điểm thứ ${formatOrdinal(index)} sớm hơn điểm trước đó.`,
  invalidTime: (index: number, raw: string) =>
    `Điểm thứ ${formatOrdinal(index)} có thời gian không đọc được ("${raw}"), bỏ qua thời gian của điểm này.`,
  partialElevation: (withEle: number, total: number) =>
    `Chỉ ${formatOrdinal(withEle)}/${formatOrdinal(total)} điểm có độ cao; các điểm còn lại để trống, không được điền.`,
  noElevation: () => 'File không có dữ liệu độ cao.',
  routeIgnored: () => 'File có cả track và route: dùng track, bỏ qua route.',
  more: (n: number) => `…và ${formatOrdinal(n)} mục cùng loại khác.`,
};
