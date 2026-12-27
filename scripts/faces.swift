// Every person in every frame: faces with how far the mouth is open, and bodies, which are also found from the side.
// Uses the Mac's built-in Vision model. stdin: raw BGRA frames, stdout: one line of JSON per frame, in pixels from the top left:
// {"f": [[x, y, width, height, mouth, turned], …], "b": [[head x, head y, neck x, neck y, shoulder distance, sure], …]}
// mouth: the gap between the lips as a share of the face's height; turned: the head's yaw in radians.
// Usage: faces <width> <height>
import CoreVideo
import Foundation
import Vision

let w = Int(CommandLine.arguments[1])!, h = Int(CommandLine.arguments[2])!
let frameBytes = w * h * 4
let input = FileHandle.standardInput, output = FileHandle.standardOutput

while true {
    var data = Data()
    while data.count < frameBytes {
        guard let part = try? input.read(upToCount: frameBytes - data.count), !part.isEmpty else { break }
        data.append(part)
    }
    if data.count < frameBytes { break }
    autoreleasepool {
        var pb: CVPixelBuffer?
        CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &pb)
        CVPixelBufferLockBaseAddress(pb!, [])
        let stride = CVPixelBufferGetBytesPerRow(pb!), base = CVPixelBufferGetBaseAddress(pb!)!
        data.withUnsafeBytes { src in for y in 0..<h { memcpy(base + y * stride, src.baseAddress! + y * w * 4, w * 4) } }
        CVPixelBufferUnlockBaseAddress(pb!, [])
        let request = VNDetectFaceLandmarksRequest()
        let pose = VNDetectHumanBodyPoseRequest()
        try? VNImageRequestHandler(cvPixelBuffer: pb!).perform([request, pose])
        let bodies = (pose.results ?? []).compactMap { b -> String? in
            guard let all = try? b.recognizedPoints(.all) else { return nil }
            func at(_ n: VNHumanBodyPoseObservation.JointName) -> (Double, Double)? {
                guard let p = all[n], p.confidence > 0.2 else { return nil }
                return (Double(p.location.x) * Double(w), (1 - Double(p.location.y)) * Double(h))
            }
            let head = [at(.nose), at(.leftEye), at(.rightEye), at(.leftEar), at(.rightEar)].compactMap { $0 }
            guard !head.isEmpty, let neck = at(.neck) else { return nil }
            var wide = 0.0
            if let l = at(.leftShoulder), let r = at(.rightShoulder) { wide = abs(l.0 - r.0) }
            let n = Double(head.count)
            return String(format: "[%.1f,%.1f,%.1f,%.1f,%.1f,%.2f]", head.map { $0.0 }.reduce(0, +) / n, head.map { $0.1 }.reduce(0, +) / n, neck.0, neck.1, wide, b.confidence)
        }
        let faces = (request.results ?? []).map { f -> String in
            let b = f.boundingBox
            var gap = 0.0
            if let lips = f.landmarks?.innerLips?.normalizedPoints, lips.count > 3 {
                let ys = lips.map { Double($0.y) }
                gap = ys.max()! - ys.min()!
            }
            return String(format: "[%.1f,%.1f,%.1f,%.1f,%.4f,%.2f]", b.minX * Double(w), (1 - b.maxY) * Double(h), b.width * Double(w), b.height * Double(h), gap, f.yaw?.doubleValue ?? 0)
        }
        output.write(("{\"f\":[" + faces.joined(separator: ",") + "],\"b\":[" + bodies.joined(separator: ",") + "]}\n").data(using: .utf8)!)
    }
}
