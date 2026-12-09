import AppKit
import ImageIO

private let cellWidth = 72
private let cellHeight = 48
private let frameCount = 9
private let uptime = { ProcessInfo.processInfo.systemUptime }

// ImageIO and the alpha buffer use top-origin image coordinates; AppKit uses
// bottom-origin screen and view coordinates. Draw and hit test the same frame.
private struct Frame {
    let image: NSImage
    let alpha: [UInt8]
    let firstInkRow: Int

    init?(_ cgImage: CGImage) {
        guard let mask = CGContext(data: nil, width: cellWidth, height: cellHeight,
                                   bitsPerComponent: 8, bytesPerRow: cellWidth * 4,
                                   space: CGColorSpaceCreateDeviceRGB(),
                                   bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
              let data = mask.data else { return nil }
        mask.draw(cgImage, in: CGRect(x: 0, y: 0, width: cellWidth, height: cellHeight))
        let rgba = data.assumingMemoryBound(to: UInt8.self)
        alpha = (0..<(cellWidth * cellHeight)).map { rgba[$0 * 4 + 3] }
        firstInkRow = (alpha.firstIndex { $0 > 0 } ?? 0) / cellWidth
        image = NSImage(cgImage: cgImage, size: NSSize(width: cellWidth, height: cellHeight))
    }

    func contains(_ point: NSPoint, size: NSSize, mirrored: Bool) -> Bool {
        guard size.width > 0, size.height > 0,
              point.x >= 0, point.x < size.width, point.y >= 0, point.y < size.height else { return false }
        let x = Int(point.x / size.width * CGFloat(cellWidth))
        let y = cellHeight - 1 - Int(point.y / size.height * CGFloat(cellHeight))
        return alpha[y * cellWidth + (mirrored ? cellWidth - 1 - x : x)] > 0
    }
}

@MainActor private final class PetView: NSView {
    let frames: [Frame]
    var index = 0
    var mirrored = false
    var onTap: (() -> Void)?

    init?(sheetURL: URL) {
        guard let source = CGImageSourceCreateWithURL(sheetURL as CFURL, nil),
              let sheet = CGImageSourceCreateImageAtIndex(source, 0, nil),
              sheet.width == cellWidth * frameCount, sheet.height == cellHeight else { return nil }
        frames = (0..<frameCount).compactMap { n in
            let sourceRect = CGRect(x: n * cellWidth, y: 0, width: cellWidth, height: cellHeight)
            return sheet.cropping(to: sourceRect).flatMap(Frame.init)
        }
        guard frames.count == frameCount else { return nil }
        super.init(frame: .zero)
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("Tap Dave")
    }

    required init?(coder: NSCoder) { nil }
    override var isOpaque: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func accessibilityPerformPress() -> Bool { onTap?(); return true }
    override func mouseDown(with event: NSEvent) {
        if isOnFur(convert(event.locationInWindow, from: nil)) { onTap?() }
    }

    func isOnFur(_ point: NSPoint) -> Bool {
        frames[index].contains(point, size: bounds.size, mirrored: mirrored)
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let cg = NSGraphicsContext.current?.cgContext else { return }
        cg.clear(bounds)
        cg.saveGState()
        cg.interpolationQuality = .none
        if mirrored {
            cg.translateBy(x: bounds.width, y: 0)
            cg.scaleBy(x: -1, y: 1)
        }
        frames[index].image.draw(in: bounds, from: .zero, operation: .sourceOver, fraction: 1,
                                 respectFlipped: false, hints: [.interpolation: NSImageInterpolation.none.rawValue])
        cg.restoreGState()
    }
}

@MainActor private final class UsageMeter: NSView {
    private static let attributes: [NSAttributedString.Key: Any] = [
        .font: NSFont.monospacedDigitSystemFont(ofSize: 10.5, weight: .semibold),
        .foregroundColor: NSColor(srgbRed: 0.94, green: 0.95, blue: 0.88, alpha: 1)
    ]
    private(set) var baseSize = NSSize(width: 78, height: 27)
    private(set) var agent = ""
    private(set) var remainingPercent: Int?

    func update(agent: String, remainingPercent: Int?) {
        if self.agent != agent {
            self.agent = agent
            // Reserve two six-point margins, an eight-point gap and the widest percentage.
            let nameWidth = (agent as NSString).size(withAttributes: Self.attributes).width
            let numberWidth = ("100% left" as NSString).size(withAttributes: Self.attributes).width
            baseSize.width = max(78, ceil(nameWidth + numberWidth + 20))
        }
        self.remainingPercent = remainingPercent
        needsDisplay = true
    }

    override var isOpaque: Bool { false }

    override func draw(_ dirtyRect: NSRect) {
        guard let cg = NSGraphicsContext.current?.cgContext, let remainingPercent else { return }
        cg.clear(bounds)
        cg.saveGState()
        defer { cg.restoreGState() }
        cg.scaleBy(x: bounds.width / baseSize.width, y: bounds.height / baseSize.height)
        let face = NSBezierPath(roundedRect: NSRect(origin: .zero, size: baseSize).insetBy(dx: 0.5, dy: 0.5),
                                xRadius: 4, yRadius: 4)
        NSColor(srgbRed: 0.09, green: 0.14, blue: 0.13, alpha: 1).setFill()
        face.fill()
        NSColor(srgbRed: 0.43, green: 0.51, blue: 0.46, alpha: 1).setStroke()
        face.stroke()
        let attributes = Self.attributes
        (agent as NSString).draw(at: NSPoint(x: 6, y: 9), withAttributes: attributes)
        let value = "\(remainingPercent)% left" as NSString
        let right = baseSize.width - 6
        value.draw(at: NSPoint(x: right - value.size(withAttributes: attributes).width, y: 9),
                   withAttributes: attributes)
        let track = NSRect(x: 6, y: 4, width: baseSize.width - 12, height: 3)
        NSColor(srgbRed: 0.34, green: 0.40, blue: 0.36, alpha: 1).setFill()
        track.fill()
        NSColor(srgbRed: 0.76, green: 0.88, blue: 0.66, alpha: 1).setFill()
        NSRect(x: track.minX, y: track.minY, width: track.width * CGFloat(remainingPercent) / 100,
               height: track.height).fill()
    }
}

private final class PetPanel: NSPanel {
    convenience init(content: NSView) {
        self.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        backgroundColor = .clear
        isOpaque = false
        hasShadow = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        ignoresMouseEvents = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .stationary]
        contentView = content
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private struct Message: Decodable {
    let type: String
    let reason: String?
    let focused: Bool?
    let visible: Bool?
    let errors: Int?
    let usageLimited: Bool?
    let remainingPercent: Int?
    let usageAgentLabel: String?
    let roam: Bool?
    let barHeight: Double?
    let zoom: Double?
    let reducedMotion: Bool?
}

@MainActor private final class Overlay: NSObject {
    let targetPID: pid_t
    let appBundle: URL?
    let panel: PetPanel
    let view: PetView
    let meter: UsageMeter
    let meterPanel: PetPanel
    var input: DispatchSourceRead?
    var timer: Timer?
    var buffer = Data()
    var focused = false, enabled = false, hasErrors = false, roam = true
    var usageLimited = false
    var reduceMotion: Bool?
    var barHeight: CGFloat = 22
    var zoom: CGFloat = 1
    var codeRect: CGRect?
    var nextWindowCheck = 0.0
    var lastTick = 0.0
    var position = 0.63, direction = 1.0
    var walkUntil = 0.0, restUntil = 0.0, hissUntil = 0.0, fleeUntil = 0.0
    var eatUntil = 0.0
    var escapeAfterHiss = false
    var lastPointer: NSPoint?
    var pursuit = 0.0

    init?(pid: pid_t, sheetURL: URL, appRoot: String?) {
        targetPID = pid
        var dir = appRoot.map { URL(fileURLWithPath: $0).resolvingSymlinksInPath().standardizedFileURL }
        while let url = dir, url.pathExtension != "app" {
            let parent = url.deletingLastPathComponent()
            dir = (parent.path == url.path || parent.path.isEmpty) ? nil : parent
        }
        appBundle = dir
        guard let sprite = PetView(sheetURL: sheetURL) else { return nil }
        view = sprite
        panel = PetPanel(content: sprite)
        meter = UsageMeter(frame: .zero)
        // A separate click-through window leaves the original sprite's pointer target intact.
        meterPanel = PetPanel(content: meter)
        meter.setAccessibilityElement(false)
        super.init()
        sprite.onTap = { [weak self] in
            guard let self, !self.usageLimited else { return }
            self.hiss(tapped: true)
            FileHandle.standardOutput.write(Data("{\"type\":\"tap\"}\n".utf8))
        }
    }

    func start() {
        let center = NSWorkspace.shared.notificationCenter
        for notification in [NSWorkspace.didActivateApplicationNotification,
                             NSWorkspace.activeSpaceDidChangeNotification] {
            center.addObserver(self, selector: #selector(environmentChanged), name: notification, object: nil)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(environmentChanged),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
        let reader = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
        reader.setEventHandler { [weak self] in self?.readInput() }
        reader.resume()
        input = reader
    }

    private func readInput() {
        let data = FileHandle.standardInput.availableData
        if data.isEmpty { NSApp.terminate(nil); return }
        buffer.append(data)
        while let newline = buffer.firstIndex(of: 10) {
            let line = buffer.prefix(upTo: newline)
            let message = try? JSONDecoder().decode(Message.self, from: line)
            buffer.removeSubrange(...newline)
            if let message { apply(message) }
        }
        if buffer.count > 65_536 { buffer.removeAll() }
    }

    private func apply(_ message: Message) {
        if message.type == "hiss" {
            if focused && enabled && !usageLimited { hiss(tapped: message.reason == "tap") }
            return
        }
        if message.type == "eat" {
            if focused && enabled && !usageLimited && !hasErrors {
                eatUntil = max(uptime(), hissUntil) + 1.45
                fleeUntil = 0
                pursuit = 0
                tick()
            }
            return
        }
        guard message.type == "state", let focus = message.focused, let visible = message.visible else { return }
        focused = focus
        enabled = visible
        hasErrors = (message.errors ?? 0) > 0
        usageLimited = message.usageLimited ?? false
        let reading = message.remainingPercent.flatMap { (0...100).contains($0) ? $0 : nil }
        let agent = message.usageAgentLabel ?? "Codex"
        if reading != meter.remainingPercent || agent != meter.agent {
            meter.update(agent: agent, remainingPercent: reading)
            view.setAccessibilityValue(reading.map { "\(agent) quota, \($0) percent remaining" })
        }
        if hasErrors || usageLimited {
            eatUntil = 0
            fleeUntil = 0
            pursuit = 0
        }
        if usageLimited {
            hissUntil = 0
            escapeAfterHiss = false
        }
        roam = message.roam ?? true
        reduceMotion = message.reducedMotion
        barHeight = min(160, max(0, message.barHeight ?? 22))
        zoom = min(5, max(0.25, message.zoom ?? 1))
        if !focused || !enabled {
            timer?.invalidate()
            timer = nil
            hide()
        } else {
            if timer == nil {
                // Pointer tracking is local polling; no global event tap or input-monitoring permission.
                let refresh = Timer(timeInterval: 1.0 / 30, target: self,
                                    selector: #selector(tick), userInfo: nil, repeats: true)
                RunLoop.main.add(refresh, forMode: .common)
                timer = refresh
            }
            nextWindowCheck = 0
            tick()
        }
    }

    @objc private func environmentChanged() {
        hide()
        nextWindowCheck = 0
        if focused && enabled { tick() }
    }

    private func hide() {
        if meterPanel.isVisible { meterPanel.orderOut(nil) }
        if panel.isVisible { panel.orderOut(nil) }
        panel.ignoresMouseEvents = true
        codeRect = nil
        lastPointer = nil
        pursuit = 0
        hissUntil = 0
        eatUntil = 0
        fleeUntil = 0
        escapeAfterHiss = false
    }

    // Some extension hosts report a utility PID. In that case appRoot identifies the
    // precise Code bundle. Only owner, layer and geometry are read from the window list.
    private func codePID() -> pid_t? {
        guard let front = NSWorkspace.shared.frontmostApplication else { return nil }
        if let bundle = appBundle {
            guard front.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == bundle.path else { return nil }
            let candidate = NSRunningApplication(processIdentifier: targetPID)
            if candidate?.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == bundle.path,
               front.processIdentifier != targetPID { return nil }
        } else if front.processIdentifier != targetPID { return nil }
        return front.processIdentifier
    }

    // WindowServer reports front-to-back bounds relative to the primary screen's top
    // left. AppKit measures up from its bottom left, including on stacked displays.
    private func windowRect(pid: pid_t) -> CGRect? {
        guard let mainTop = NSScreen.screens.first?.frame.maxY,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                     kCGNullWindowID) as? [[String: Any]] else { return nil }
        for win in list where (win[kCGWindowOwnerPID as String] as? Int32) == pid &&
            (win[kCGWindowLayer as String] as? Int) == 0 {
            guard let raw = win[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: raw as CFDictionary),
                  rect.width >= 120, rect.height >= 80 else { continue }
            return CGRect(x: rect.minX, y: mainTop - rect.maxY, width: rect.width, height: rect.height)
        }
        return nil
    }

    private func hiss(tapped: Bool) {
        hissUntil = uptime() + 1.25
        eatUntil = 0
        fleeUntil = 0
        escapeAfterHiss = tapped || escapeAfterHiss
        pursuit = 0
        tick()
    }

    private func escape(fromLeft: Bool, reduce: Bool, travel: Double, now: Double) {
        direction = fromLeft ? 1 : -1
        if (position > 0.82 && direction > 0) || (position < 0.18 && direction < 0) {
            direction *= -1
        }
        if reduce { position = min(1, max(0, position + direction * min(0.45, 135 / travel))) }
        fleeUntil = now + 0.77
        restUntil = fleeUntil + 1.2
        pursuit = 0
    }

    @objc private func tick() {
        guard focused && enabled else { return }
        let now = uptime()
        let dt = min(0.08, max(0, now - lastTick))
        lastTick = now
        if now >= nextWindowCheck {
            nextWindowCheck = now + 0.12
            codeRect = codePID().flatMap(windowRect)
        }
        guard let area = codeRect, area.height > barHeight else {
            if panel.isVisible { hide() }
            return
        }
        let reduced = reduceMotion ?? NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let backing = NSScreen.screens.first(where: { $0.frame.intersects(area) })?.backingScaleFactor ?? 2
        let scale = min(3, max(1, (1.5 * zoom * backing).rounded() / backing))
        let travel = max(1, area.width - Double(cellWidth) * scale - 14)
        let mouse = NSEvent.mouseLocation
        let lyingDown = hasErrors || usageLimited
        let hissing = now < hissUntil
        let eating = !hissing && !lyingDown && now < eatUntil
        let canMove = !lyingDown && !hissing && !eating
        if !hissing && !eating && escapeAfterHiss {
            escapeAfterHiss = false
            if canMove { escape(fromLeft: mouse.x < panel.frame.midX, reduce: reduced, travel: travel, now: now) }
        }

        if canMove && now >= fleeUntil {
            if let prev = lastPointer, panel.isVisible {
                let center = NSPoint(x: panel.frame.midX, y: panel.frame.midY)
                let distance = hypot(mouse.x - center.x, mouse.y - center.y)
                let closing = hypot(prev.x - center.x, prev.y - center.y) - distance
                if distance <= panel.frame.width * 0.76, closing > 0 {
                    pursuit += min(8, closing)
                    if pursuit >= 17 {
                        escape(fromLeft: mouse.x < center.x, reduce: reduced, travel: travel, now: now)
                    }
                } else if closing < 0 || distance > panel.frame.width { pursuit = 0 }
            }
        }
        lastPointer = mouse
        let fleeing = now < fleeUntil && canMove
        if now >= restUntil && now >= walkUntil {
            walkUntil = now + 4.6
            restUntil = walkUntil + 1.8
        }
        let walking = canMove && !reduced && (fleeing || (roam && now < walkUntil))
        if walking {
            let speed = (fleeing ? 230.0 : 27.0) * scale / 1.5
            position += direction * speed * dt / travel
            if position <= 0 || position >= 1 {
                position = min(1, max(0, position))
                direction *= -1
            }
        }
        let stride = reduced ? 0 : Int(now * (walking || hissing || eating ? 6.5 : 1.15)) % 2
        let frame: Int
        if hissing { frame = 4 + stride }
        else if lyingDown { frame = 6 }
        else if eating { frame = 7 + stride }
        else if walking { frame = 2 + stride }
        else { frame = stride }
        let mirror = direction < 0 && !hissing
        let grow = hissing ? 1 + (reduced ? 1 : min(1, max(0, (1.25 - (hissUntil - now)) / 0.13))) * 0.9 : 1
        let meterScale = min(2.0, max(1.0, zoom), area.width / meter.baseSize.width)
        let meterSize = NSSize(width: (meter.baseSize.width * meterScale).rounded(),
                               height: (meter.baseSize.height * meterScale).rounded())
        let gap = (3 * meterScale).rounded()
        let available = area.height - barHeight
        let showMeter = meter.remainingPercent != nil && available > meterSize.height + gap + 8
        let overhead = showMeter ? meterSize.height + gap : 0
        let fit = min(scale * grow, area.width / Double(cellWidth), (available - overhead) / 45)
        let size = NSSize(width: Double(cellWidth) * fit, height: Double(cellHeight) * fit)
        let centerX = area.minX + 7 + Double(cellWidth) * scale / 2 + position * travel
        let left = min(area.maxX - size.width, max(area.minX, centerX - size.width / 2))
        // Every frame has three transparent rows below the paws.
        let rect = NSRect(x: left.rounded(), y: (area.minY + barHeight - size.height * 3 / 48).rounded(),
                          width: size.width.rounded(), height: size.height.rounded())
        if rect != panel.frame { panel.setFrame(rect, display: false) }
        if view.index != frame || view.mirrored != mirror {
            view.index = frame
            view.mirrored = mirror
            view.needsDisplay = true
        }
        if !panel.isVisible { panel.orderFrontRegardless() }
        if showMeter {
            // Head centers in the source atlas: standing, running, forward hiss, prone, and chewing.
            let headX: CGFloat
            switch frame {
            case 4, 5: headX = 40
            case 6: headX = 56
            case 7, 8: headX = 45
            default: headX = 51
            }
            let anchor = rect.minX + rect.width * (mirror ? 72 - headX : headX) / 72
            let x = max(area.minX, min(area.maxX - meterSize.width, anchor - meterSize.width / 2))
            let topOfFur = rect.maxY - rect.height * CGFloat(view.frames[frame].firstInkRow) / CGFloat(cellHeight)
            let y = min(area.maxY - meterSize.height, topOfFur + gap)
            let meterRect = NSRect(x: x.rounded(), y: y.rounded(),
                                   width: meterSize.width, height: meterSize.height)
            if meterPanel.frame != meterRect { meterPanel.setFrame(meterRect, display: true) }
            if !meterPanel.isVisible { meterPanel.orderFrontRegardless() }
        } else if meterPanel.isVisible {
            meterPanel.orderOut(nil)
        }
        let local = NSPoint(x: mouse.x - rect.minX, y: mouse.y - rect.minY)
        let passThrough = !view.isOnFur(local)
        if panel.ignoresMouseEvents != passThrough { panel.ignoresMouseEvents = passThrough }
    }
}

// Cocoa normally activates a windowed process during launch. Keep the helper
// in background mode through launch, then allow the nonactivating panel.
@MainActor private final class Launcher: NSObject, NSApplicationDelegate {
    var overlay: Overlay?

    func applicationDidFinishLaunching(_ notification: Notification) {
        DispatchQueue.main.async { [self] in
            let args = CommandLine.arguments
            guard args.count >= 3, let pid = Int32(args[1]), pid > 0 else { exit(64) }
            NSApp.setActivationPolicy(.accessory)
            guard let pet = Overlay(pid: pid, sheetURL: URL(fileURLWithPath: args[2]),
                                    appRoot: args.count > 3 ? args[3] : nil) else { exit(66) }
            overlay = pet
            pet.start()
        }
    }
}

@main private enum Main {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let launcher = Launcher()
        app.delegate = launcher
        withExtendedLifetime(launcher) { app.run() }
    }
}
