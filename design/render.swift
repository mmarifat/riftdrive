// Turns SVG files into PNGs. Run: swift design/render.swift <in.svg> <out.png> <size> [more triples]
import AppKit

let args = Array(CommandLine.arguments.dropFirst())
for i in stride(from: 0, to: args.count, by: 3) {
  let image = NSImage(contentsOfFile: args[i])!
  let size = Int(args[i + 2])!
  // App icons may not hold transparency, so only drawings without a ground keep it.
  let clear = !(try! String(contentsOfFile: args[i], encoding: .utf8)).contains("data-solid")
  let alpha: CGImageAlphaInfo = clear ? .premultipliedLast : .noneSkipLast
  let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: alpha.rawValue)!
  NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
  image.draw(in: NSRect(x: 0, y: 0, width: size, height: size))
  try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[i + 1]))
}
