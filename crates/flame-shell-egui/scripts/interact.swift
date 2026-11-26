// Targeted macOS input for C39 only. Usage: interact PID SECONDS
// Events are posted to the owned process, not the frontmost unrelated app.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
guard AXIsProcessTrusted() else {
    fputs("C39 input helper has no Accessibility permission; no events sent. Use native computer-use automation.\n", stderr)
    exit(2)
}
let pid = pid_t(CommandLine.arguments[1])!
let seconds = Double(CommandLine.arguments[2])!
guard let app = NSRunningApplication(processIdentifier: pid) else { fatalError("C39 PID missing") }
app.activate(options: [.activateAllWindows])
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as! [[String:Any]]
guard let window = windows.first(where: { ($0[kCGWindowOwnerPID as String] as? Int32)==pid && ($0[kCGWindowLayer as String] as? Int)==0 }),
      let bounds = window[kCGWindowBounds as String] as? [String:Double] else { fatalError("C39 visible window missing") }
let origin = CGPoint(x:bounds["X"]!,y:bounds["Y"]!)
let point = CGPoint(x:origin.x+500,y:origin.y+400)
func mouse(_ type:CGEventType,_ p:CGPoint) {
    let e=CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:.left)!
    e.postToPid(pid)
}
func key(_ code:CGKeyCode) {
    for down in [true,false] {
        let e=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:down)!
        if let i=keys.firstIndex(of:code) {
            var text=Array(String(i+1).utf16)
            e.keyboardSetUnicodeString(stringLength:text.count,unicodeString:&text)
        }
        e.postToPid(pid)
    }
}
// Mac key codes for 1–7. Focus, recipe changes, orbit and wheel in each cycle.
let keys:[CGKeyCode]=[18,19,20,21,23,22,26]
let start=Date(); var step=0
while Date().timeIntervalSince(start)<seconds && !app.isTerminated {
    if step % 90 == 0 { key(keys[(step/90)%keys.count]) }
    if step % 180 == 40 { key(48); key(124) } // Tab / right arrow: focus and slider path
    if step % 180 == 50 { key(53); key(26) } // Escape and reopen drawer
    let phase=step%90
    let p=CGPoint(x:point.x+sin(Double(step)*0.06)*90,y:point.y+cos(Double(step)*0.04)*55)
    if phase==0 {mouse(.leftMouseDown,p)}
    else if phase<60 {mouse(.leftMouseDragged,p)}
    else if phase==60 {mouse(.leftMouseUp,p)}
    else if phase==70 {
        let e=CGEvent(scrollWheelEvent2Source:nil,units:.pixel,wheelCount:1,wheel1:step%180<90 ? 18 : -18,wheel2:0,wheel3:0)!
        e.location=p; e.postToPid(pid)
    }
    step+=1; Thread.sleep(forTimeInterval:1.0/60.0)
}
mouse(.leftMouseUp,point)
print("C39 targeted script: \(step) ticks, PID \(pid), \(Date().timeIntervalSince(start)) s")
