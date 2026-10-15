import AppKit

// Repo-native, reproducible icon. No downloaded brand assets or image tools.
let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
  .appendingPathComponent("work/VimCanvas.iconset")
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let pixels = size * scale
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    let p = CGFloat(pixels)
    let tile = NSBezierPath(roundedRect: NSRect(x: p * 0.07, y: p * 0.07, width: p * 0.86, height: p * 0.86),
      xRadius: p * 0.19, yRadius: p * 0.19)
    NSGradient(starting: NSColor(calibratedRed: 0.08, green: 0.17, blue: 0.23, alpha: 1),
      ending: NSColor(calibratedRed: 0.03, green: 0.06, blue: 0.09, alpha: 1))!.draw(in: tile, angle: -70)
    let style = NSMutableParagraphStyle()
    style.alignment = .center
    let attributes: [NSAttributedString.Key: Any] = [
      .font: NSFont.monospacedSystemFont(ofSize: p * 0.48, weight: .bold),
      .foregroundColor: NSColor(calibratedRed: 0.37, green: 0.90, blue: 0.70, alpha: 1),
      .paragraphStyle: style
    ]
    ("V" as NSString).draw(in: NSRect(x: 0, y: p * 0.23, width: p, height: p * 0.59), withAttributes: attributes)
    NSColor(calibratedRed: 0.48, green: 0.68, blue: 1, alpha: 1).setFill()
    NSBezierPath(rect: NSRect(x: p * 0.29, y: p * 0.23, width: p * 0.42, height: p * 0.045)).fill()
    NSGraphicsContext.restoreGraphicsState()
    let suffix = scale == 2 ? "@2x" : ""
    try bitmap.representation(using: .png, properties: [:])!
      .write(to: folder.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
  }
}
