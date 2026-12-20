// Dibuja los iconos de la app: una caja 3×3 de la cuadrícula con un 7 a bolígrafo azul.
// Uso: swift tools/make-icons.swift <carpeta-salida>
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icons"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

func color(_ hex: UInt32) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}
let paper = color(0xF1EFE9), raised = color(0xF9F8F4), ink = color(0x1B1B1F), blue = color(0x1F3FA8), fine = color(0xCFCBC1), hl = color(0xFFE989)

func draw(size: Int, inset: CGFloat, name: String) {
  let s = CGFloat(size)
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  paper.setFill(); NSRect(x: 0, y: 0, width: s, height: s).fill()

  let g = s * (1 - 2 * inset)          // lado de la caja
  let o = (s - g) / 2
  let c = g / 3
  raised.setFill(); NSRect(x: o, y: o, width: g, height: g).fill()
  // casilla subrayada (centro)
  hl.setFill(); NSRect(x: o + c, y: o + c, width: c, height: c).fill()
  // líneas finas
  fine.setStroke()
  for k in 1...2 {
    let p = NSBezierPath(); p.lineWidth = max(1, s * 0.008)
    p.move(to: NSPoint(x: o + CGFloat(k) * c, y: o)); p.line(to: NSPoint(x: o + CGFloat(k) * c, y: o + g))
    p.move(to: NSPoint(x: o, y: o + CGFloat(k) * c)); p.line(to: NSPoint(x: o + g, y: o + CGFloat(k) * c))
    p.stroke()
  }
  // borde grueso
  ink.setStroke()
  let border = NSBezierPath(rect: NSRect(x: o, y: o, width: g, height: g).insetBy(dx: s * 0.018, dy: s * 0.018))
  border.lineWidth = s * 0.036; border.stroke()

  func digit(_ t: String, col: Int, row: Int, font: NSFont, color: NSColor) {
    let attr: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
    let str = NSAttributedString(string: t, attributes: attr)
    let sz = str.size()
    let x = o + CGFloat(col) * c + (c - sz.width) / 2
    let y = o + CGFloat(2 - row) * c + (c - sz.height) / 2
    str.draw(at: NSPoint(x: x, y: y))
  }
  let serifDesc = NSFont.systemFont(ofSize: c * 0.62, weight: .semibold).fontDescriptor.withDesign(.serif)!
  let serif = NSFont(descriptor: serifDesc, size: c * 0.62)!
  let roundDesc = NSFont.systemFont(ofSize: c * 0.7, weight: .medium).fontDescriptor.withDesign(.rounded)!
  let rounded = NSFont(descriptor: roundDesc, size: c * 0.7)!
  digit("5", col: 0, row: 0, font: serif, color: ink)
  digit("3", col: 2, row: 1, font: serif, color: ink)
  digit("8", col: 1, row: 2, font: serif, color: ink)
  digit("7", col: 1, row: 1, font: rounded, color: blue)

  NSGraphicsContext.restoreGraphicsState()
  let data = rep.representation(using: .png, properties: [:])!
  try! data.write(to: URL(fileURLWithPath: "\(out)/\(name)"))
}

draw(size: 180, inset: 0.12, name: "icon-180.png")
draw(size: 192, inset: 0.12, name: "icon-192.png")
draw(size: 512, inset: 0.12, name: "icon-512.png")
draw(size: 512, inset: 0.2, name: "icon-maskable-512.png")
print("Iconos en \(out)")
