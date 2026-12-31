// 第 4 轮：数值和说明按卡片数量算可用宽度（3 张卡时每张内宽只剩约 250，原来固定按 300 排会出框；1~2 张卡时又白白挤成两行）
function cardFitW(n) {
  const padX = typeof KIT_PAD_X === "number" ? KIT_PAD_X : 60;
  const k = Math.max(1, n || 1);
  return Math.max(200, Math.min(560, Math.floor((KIT_W - 2 * padX - 20 * (k - 1)) / k) - 50));
}
function DataCard({ line, i, px, fitW = 300 }) {
