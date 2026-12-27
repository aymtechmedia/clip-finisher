// Person cut-out using the Mac's built-in Vision model (no download, no account).
// stdin: raw BGRA frames, stdout: raw 8-bit masks of the same size.
// Usage: matte <width> <height> [away.txt]
// away.txt has a line per frame with points "x,y x,y" on other people: whatever contains one of them is left out.
import CoreVideo
import Foundation
import Vision

let w = Int(CommandLine.arguments[1])!, h = Int(CommandLine.arguments[2])!
let frameBytes = w * h * 4
let input = FileHandle.standardInput, output = FileHandle.standardOutput
var last = [UInt8](repeating: 0, count: w * h)
var n = 0, missed = 0
let away: [[(Int, Int)]] = CommandLine.arguments.count > 3 ? try! String(contentsOfFile: CommandLine.arguments[3], encoding: .utf8)
    .components(separatedBy: "\n").map { $0.split(separator: " ").map { let p = $0.split(separator: ","); return (Int(p[0])!, Int(p[1])!) } } : []

// The parts of the picture to keep: all of them, without the ones that hold somebody else's head.
func wanted(_ r: VNInstanceMaskObservation, _ points: [(Int, Int)]) -> IndexSet {
    if points.isEmpty { return r.allInstances }
    let m = r.instanceMask
    CVPixelBufferLockBaseAddress(m, .readOnly); defer { CVPixelBufferUnlockBaseAddress(m, .readOnly) }
    let mw = CVPixelBufferGetWidth(m), mh = CVPixelBufferGetHeight(m), ms = CVPixelBufferGetBytesPerRow(m)
    let p = CVPixelBufferGetBaseAddress(m)!.assumingMemoryBound(to: UInt8.self)
    var keep = r.allInstances
    for (x, y) in points { keep.remove(Int(p[min(mh - 1, y * mh / h) * ms + min(mw - 1, x * mw / w)])) }
    return keep.isEmpty ? r.allInstances : keep
}

while true {
    var data = Data()
    while data.count < frameBytes {
        guard let part = try? input.read(upToCount: frameBytes - data.count), !part.isEmpty else { break }
        data.append(part)
    }
    if data.count < frameBytes { break }
    autoreleasepool {
        var pb: CVPixelBuffer?
        CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA,
                            [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &pb)
        CVPixelBufferLockBaseAddress(pb!, [])
        let stride = CVPixelBufferGetBytesPerRow(pb!), base = CVPixelBufferGetBaseAddress(pb!)!
        data.withUnsafeBytes { src in
            for y in 0..<h { memcpy(base + y * stride, src.baseAddress! + y * w * 4, w * 4) }
        }
        CVPixelBufferUnlockBaseAddress(pb!, [])
        let handler = VNImageRequestHandler(cvPixelBuffer: pb!)
        let request = VNGenerateForegroundInstanceMaskRequest()
        try? handler.perform([request])
        if let r = request.results?.first,
           let m = try? r.generateScaledMaskForImage(forInstances: wanted(r, n < away.count ? away[n] : []), from: handler) {
            CVPixelBufferLockBaseAddress(m, .readOnly)
            let ms = CVPixelBufferGetBytesPerRow(m) / 4
            let p = CVPixelBufferGetBaseAddress(m)!.assumingMemoryBound(to: Float32.self)
            for y in 0..<h { for x in 0..<w { last[y * w + x] = UInt8(max(0, min(1, p[y * ms + x])) * 255) } }
            CVPixelBufferUnlockBaseAddress(m, .readOnly)
        } else { missed += 1 }  // keep the previous mask rather than flashing
        output.write(Data(last))
        n += 1
    }
}
FileHandle.standardError.write("matte: \(n) frames, \(missed) without a subject\n".data(using: .utf8)!)
