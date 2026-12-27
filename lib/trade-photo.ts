"use client";

// Kompres foto barang bekas sekecil mungkin sebelum disimpan.
import { isApiMode, uploadMedia } from "./api";

export const MAX_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const TARGET_LENGTH = 140_000; // panjang data URL, kira-kira 100 KB

export async function prepareTradePhoto(file: File): Promise<string> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser tidak bisa memproses foto.");

    let side = 1024;
    let quality = 0.65;
    let dataUrl = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= TARGET_LENGTH) break;
      side = Math.round(side * 0.8);
      quality = Math.max(0.45, quality - 0.05);
    }

    if (!isApiMode()) return dataUrl;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      return await uploadMedia(new File([blob], "tukar-tambah.jpg", { type: "image/jpeg" }));
    } catch {
      // Cloudinary belum aktif: simpan hasil kompres langsung di data.
      return dataUrl;
    }
  } finally {
    URL.revokeObjectURL(source);
  }
}
