// Uitsnede uit een PNG naar JPEG. Gebruik: swift tools/crop_image.swift <in.png> <uit.jpg> <x> <y> <breedte> <hoogte> <max-breedte>  (x,y in pixels vanaf linksboven)
import AppKit
let a = CommandLine.arguments  // in out x y w h maxW
let img = NSImage(contentsOfFile: a[1])!
var r = CGRect(x: 0, y: 0, width: 0, height: 0)
let cg = img.cgImage(forProposedRect: &r, context: nil, hints: nil)!
let c = cg.cropping(to: CGRect(x: Int(a[3])!, y: Int(a[4])!, width: Int(a[5])!, height: Int(a[6])!))!
let maxW = Double(a[7])!, s = min(1.0, maxW / Double(c.width))
let w = Int(Double(c.width) * s), h = Int(Double(c.height) * s)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSGraphicsContext.current!.cgContext.interpolationQuality = .high
NSGraphicsContext.current!.cgContext.draw(c, in: CGRect(x: 0, y: 0, width: w, height: h))
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .jpeg, properties: [.compressionFactor: 0.82])!.write(to: URL(fileURLWithPath: a[2]))
print(w, h)
