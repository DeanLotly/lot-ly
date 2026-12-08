// A gentle warning for small photos. Google Shopping will require at least 500 x 500 pixels from January 31, 2027.
export const MIN_PHOTO_PX = 500

/** True when a photo is known to be smaller than 500 x 500 on either side. Unknown sizes are never flagged. */
export const isSmallPhoto = (w, h) => {
  const a = Number(w), b = Number(h)
  return Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 && (a < MIN_PHOTO_PX || b < MIN_PHOTO_PX)
}

export const smallPhotoCount = (photos) => (photos || []).filter((p) => p && isSmallPhoto(p.width, p.height)).length

export const smallPhotoText = (n) => n === 1
  ? 'This photo is small (under 500 × 500 pixels). It still works, but a bigger one looks sharper, and Google Shopping will ask for at least 500 × 500 from January 31, 2027.'
  : `${n} of these photos are small (under 500 × 500 pixels). They still work, but bigger ones look sharper, and Google Shopping will ask for at least 500 × 500 from January 31, 2027.`

/** Natural size of a picture the browser can show, or null if it cannot be read. */
export const readImageSize = (url) => new Promise((resolve) => {
  try {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = url
  } catch { resolve(null) }
})
