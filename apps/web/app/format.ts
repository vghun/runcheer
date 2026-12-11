const number = (value: number, digits: number) =>
  value.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const formatKm = (meters: number) => `${number(meters / 1000, 2)} km`;
export const formatMeters = (meters: number) => `${number(meters, 0)} m`;
