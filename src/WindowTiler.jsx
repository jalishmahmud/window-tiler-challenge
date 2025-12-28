import React, { useState, useRef, useEffect } from "react";

const WINDOW_BAR_HEIGHT = 30;
const SNAP_THRESHOLD = 30;

const screenSize = () => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

// Generate random pastel color
const randomColor = () => {
  const r = Math.floor(150 + Math.random() * 100);
  const g = Math.floor(150 + Math.random() * 100);
  const b = Math.floor(150 + Math.random() * 100);
  return `rgb(${r},${g},${b})`;
};

// Utility: clamp value between min and max
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

function WindowTiler() {
  const [windows, setWindows] = useState([]);
  const [dragging, setDragging] = useState(null); // {id, startX, startY, winStartX, winStartY}
  const [snapPreview, setSnapPreview] = useState(null); // {side: "left"/"right"/"top"/"bottom", x,y,width,height, targetWindowId or null}

  const containerRef = useRef(null);

  // On mount, listen for window resize to update screen size if needed
  const [screen, setScreen] = useState(screenSize());
  useEffect(() => {
    const onResize = () => setScreen(screenSize());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Create a new window on "+" click
  const createWindow = () => {
    const color = randomColor();
    // Random position inside viewport (avoid too close to edges)
    const x = Math.random() * (screen.width - 300 - 40) + 20;
    const y = Math.random() * (screen.height - 200 - 40) + 20;
    const newWin = {
      id: crypto.randomUUID(),
      x,
      y,
      width: 300,
      height: 200,
      color,
      snapped: false,
      snapParentId: null,
      snapSide: null,
      // Track children windows when split
      children: [],
      // grid orientation for children splits (null or "horizontal"/"vertical")
      gridAxis: null,
    };
    setWindows((ws) => [...ws, newWin]);
  };

  // Remove a window by id
  const closeWindow = (id) => {
    setWindows((ws) => {
      // Find window
      const win = ws.find((w) => w.id === id);
      if (!win) return ws;

      if (!win.snapped) {
        // just remove floating window
        return ws.filter((w) => w.id !== id);
      }

      // If snapped, need to promote sibling to full space and remove this window

      // Find siblings with same snapParentId
      const siblings = ws.filter(
        (w) => w.snapParentId === win.snapParentId && w.id !== id
      );

      if (siblings.length === 0) {
        // No siblings - just remove this window and clear parent's children if exists
        const newWindows = ws.filter((w) => w.id !== id);
        if (win.snapParentId) {
          // Find parent to clear children & gridAxis
          return newWindows.map((w) => {
            if (w.id === win.snapParentId) {
              return { ...w, children: [], gridAxis: null };
            }
            return w;
          });
        }
        return newWindows;
      } else if (siblings.length === 1) {
        // Only one sibling left - make sibling fill entire parent's space, remove closed window
        const sibling = siblings[0];
        const newWindows = ws.filter((w) => w.id !== id);
        return newWindows.map((w) => {
          if (w.id === sibling.id) {
            return {
              ...w,
              x: ws.find((p) => p.id === w.snapParentId)?.x ?? w.x,
              y: ws.find((p) => p.id === w.snapParentId)?.y ?? w.y,
              width:
                ws.find((p) => p.id === w.snapParentId)?.width ?? w.width,
              height:
                ws.find((p) => p.id === w.snapParentId)?.height ?? w.height,
              snapSide: null,
              snapParentId: null,
              snapped: false,
            };
          }
          if (w.id === win.snapParentId) {
            // clear parent's children & grid axis
            return { ...w, children: [], gridAxis: null };
          }
          return w;
        });
      } else {
        // More than one sibling: remove window and redistribute space between siblings
        // For simplicity: We keep siblings occupying equal split
        const newWindows = ws.filter((w) => w.id !== id);

        const parent = ws.find((w) => w.id === win.snapParentId);
        if (!parent) return newWindows;

        // Update siblings sizes to split evenly
        const isVertical = parent.gridAxis === "vertical"; // vertical = split height, horizontal = split width

        const siblingsUpdated = newWindows.map((w) => {
          if (w.snapParentId === parent.id) {
            if (isVertical) {
              return {
                ...w,
                x: parent.x,
                width: parent.width,
                height: parent.height / siblings.length,
                y:
                  parent.y +
                  (siblings.filter((s) => s.id < w.id).length *
                    (parent.height / siblings.length)),
              };
            } else {
              return {
                ...w,
                y: parent.y,
                height: parent.height,
                width: parent.width / siblings.length,
                x:
                  parent.x +
                  (siblings.filter((s) => s.id < w.id).length *
                    (parent.width / siblings.length)),
              };
            }
          }
          return w;
        });

        return siblingsUpdated;
      }
    });
  };

  // Mouse down on window bar starts dragging window
  const onDragStart = (e, id) => {
    e.preventDefault();
    const win = windows.find((w) => w.id === id);
    if (!win) return;
    setDragging({
      id,
      startX: e.clientX,
      startY: e.clientY,
      winStartX: win.x,
      winStartY: win.y,
    });
  };

  // When dragging, update position and handle snap preview
  const onDrag = (e) => {
    if (!dragging) return;

    e.preventDefault();
    const dx = e.clientX - dragging.startX;
    const dy = e.clientY - dragging.startY;

    setWindows((ws) =>
      ws.map((w) => {
        if (w.id === dragging.id) {
          // Move only floating windows or snapped windows while dragging out
          let newX = dragging.winStartX + dx;
          let newY = dragging.winStartY + dy;

          // Clamp inside viewport loosely
          newX = clamp(newX, 0, screen.width - w.width);
          newY = clamp(newY, 0, screen.height - w.height);

          return { ...w, x: newX, y: newY };
        }
        return w;
      })
    );

    // Determine snap preview for dragged window

    const win = windows.find((w) => w.id === dragging.id);
    if (!win) return;

    const mouseX = e.clientX;
    const mouseY = e.clientY;

    // We'll check edges of viewport and edges of other windows for snapping

    // Candidate snap positions to show indicator (x,y,width,height)
    // Snap to screen edges
    let preview = null;
    if (mouseX <= SNAP_THRESHOLD) {
      // Snap left edge
      preview = {
        side: "left",
        x: 0,
        y: 0,
        width: screen.width / 2,
        height: screen.height,
        targetWindowId: null,
      };
    } else if (mouseX >= screen.width - SNAP_THRESHOLD) {
      // Snap right edge
      preview = {
        side: "right",
        x: screen.width / 2,
        y: 0,
        width: screen.width / 2,
        height: screen.height,
        targetWindowId: null,
      };
    } else if (mouseY <= SNAP_THRESHOLD) {
      // Snap top edge
      preview = {
        side: "top",
        x: 0,
        y: 0,
        width: screen.width,
        height: screen.height / 2,
        targetWindowId: null,
      };
    } else if (mouseY >= screen.height - SNAP_THRESHOLD) {
      // Snap bottom edge
      preview = {
        side: "bottom",
        x: 0,
        y: screen.height / 2,
        width: screen.width,
        height: screen.height / 2,
        targetWindowId: null,
      };
    } else {
      // Check if near any snapped window edges for nested snapping

      // Find snapped windows to consider
      const snappedWindows = windows.filter((w) => w.snapped);

      for (const snapWin of snappedWindows) {
        // Get snapWin rect
        const rx = snapWin.x;
        const ry = snapWin.y;
        const rw = snapWin.width;
        const rh = snapWin.height;

        // Determine longer axis of grid (for snapping axis)
        // If gridAxis present on snapWin, use that. Otherwise allow all sides.
        const axis = snapWin.gridAxis; // "horizontal" or "vertical" or null

        // Detect proximity to snapWin edges based on axis rules:
        // If no gridAxis, snap all sides.
        // If axis = "horizontal", snap only top or bottom edges.
        // If axis = "vertical", snap only left or right edges.

        const nearLeft = Math.abs(mouseX - rx) < SNAP_THRESHOLD && mouseY >= ry && mouseY <= ry + rh;
        const nearRight = Math.abs(mouseX - (rx + rw)) < SNAP_THRESHOLD && mouseY >= ry && mouseY <= ry + rh;
        const nearTop = Math.abs(mouseY - ry) < SNAP_THRESHOLD && mouseX >= rx && mouseX <= rx + rw;
        const nearBottom = Math.abs(mouseY - (ry + rh)) < SNAP_THRESHOLD && mouseX >= rx && mouseX <= rx + rw;

        if (!axis || axis === "vertical") {
          if (nearLeft) {
            preview = {
              side: "left",
              x: rx,
              y: ry,
              width: rw / 2,
              height: rh,
              targetWindowId: snapWin.id,
            };
            break;
          }
          if (nearRight) {
            preview = {
              side: "right",
              x: rx + rw / 2,
              y: ry,
              width: rw / 2,
              height: rh,
              targetWindowId: snapWin.id,
            };
            break;
          }
        }

        if (!axis || axis === "horizontal") {
          if (nearTop) {
            preview = {
              side: "top",
              x: rx,
              y: ry,
              width: rw,
              height: rh / 2,
              targetWindowId: snapWin.id,
            };
            break;
          }
          if (nearBottom) {
            preview = {
              side: "bottom",
              x: rx,
              y: ry + rh / 2,
              width: rw,
              height: rh / 2,
              targetWindowId: snapWin.id,
            };
            break;
          }
        }
      }
    }

    setSnapPreview(preview);
  };

  // Mouse up ends drag
  const onDragEnd = (e) => {
    if (!dragging) return;
    const id = dragging.id;

    // If snapPreview exists, snap the window accordingly
    if (snapPreview) {
      const side = snapPreview.side;
      const targetId = snapPreview.targetWindowId;
      setWindows((ws) => {
        const win = ws.find((w) => w.id === id);
        if (!win) return ws;

        if (!targetId) {
          // Snap to screen edge - create a new parent window to hold snapped windows if needed
          const parentId = crypto.randomUUID();
          const parentWindow = {
            id: parentId,
            x: snapPreview.x,
            y: snapPreview.y,
            width: snapPreview.width,
            height: snapPreview.height,
            color: "#222222",
            snapped: false,
            snapParentId: null,
            snapSide: null,
            children: [id],
            gridAxis:
              side === "left" || side === "right" ? "vertical" : "horizontal",
          };

          // Snap window to half space inside parent
          const winNew = {
            ...win,
            snapped: true,
            snapParentId: parentId,
            snapSide: side,
            x: snapPreview.x,
            y: snapPreview.y,
            width: snapPreview.width,
            height: snapPreview.height,
          };

          // We also must create a sibling window for the other half (empty)
          // But for now, allow just single snapped window parent to hold one child (which occupies full space).
          // Actually, spec says window will take 50% on axis and can snap another window inside

          // We'll create parent with children array, window will be one child
          // No siblings yet.

          // Remove old window from list and add parent + updated window
          return ws
            .filter((w) => w.id !== id)
            .concat(parentWindow)
            .concat(winNew);
        } else {
          // Snap inside another window grid (nested snap)
          // Find target window (parent snap window)
          const parent = ws.find((w) => w.id === targetId);
          if (!parent) return ws;

          // Parent must be snapped window that acts as grid container for children
          // If parent has no children yet, add this window as first child
          let newChildren = parent.children || [];

          // If already snapped window, remove from previous parent's children
          let updatedWindows = ws.map((w) => {
            if (w.id === id && w.snapParentId && w.snapParentId !== parent.id) {
              // Remove from old parent's children
              return { ...w, snapParentId: null, snapSide: null, snapped: false };
            }
            return w;
          });

          // Add current window as new child of parent if not already
          if (!newChildren.includes(id)) newChildren = [...newChildren, id];

          // Update parent's gridAxis depending on snap side
          // left or right means vertical split
          // top or bottom means horizontal split
          const gridAxis =
            side === "left" || side === "right" ? "vertical" : "horizontal";

          // Calculate size and position for children windows to share space equally along axis
          const count = newChildren.length;
          const childSize = gridAxis === "vertical"
            ? { width: parent.width, height: parent.height / count }
            : { width: parent.width / count, height: parent.height };

          const childPositions = newChildren.map((childId, idx) => {
            return {
              id: childId,
              x: gridAxis === "vertical" ? parent.x : parent.x + idx * childSize.width,
              y: gridAxis === "vertical" ? parent.y + idx * childSize.height : parent.y,
              width: childSize.width,
              height: childSize.height,
              snapParentId: parent.id,
              snapped: true,
              snapSide: null,
            };
          });

          // Update parent children & gridAxis
          updatedWindows = updatedWindows.map((w) => {
            if (w.id === parent.id) {
              return { ...w, children: newChildren, gridAxis };
            }
            return w;
          });

          // Update children's sizes & positions
          updatedWindows = updatedWindows.map((w) => {
            const child = childPositions.find((c) => c.id === w.id);
            if (child) {
              return {
                ...w,
                x: child.x,
                y: child.y,
                width: child.width,
                height: child.height,
                snapParentId: child.snapParentId,
                snapped: true,
                snapSide: null,
              };
            }
            return w;
          });

          return updatedWindows;
        }
      });
    } else {
      // No snap, just keep position and mark as floating window
      setWindows((ws) =>
        ws.map((w) => {
          if (w.id === id) {
            if (w.snapParentId) {
              // Remove from parent's children and update siblings to full space
              const parent = ws.find((p) => p.id === w.snapParentId);
              if (!parent) {
                return {
                  ...w,
                  snapped: false,
                  snapParentId: null,
                  snapSide: null,
                };
              }

              const siblings = ws.filter(
                (x) => x.snapParentId === w.snapParentId && x.id !== id
              );

              if (siblings.length === 1) {
                // promote sibling to full space
                const sibling = siblings[0];
                const updatedSiblings = ws.map((s) => {
                  if (s.id === sibling.id) {
                    return {
                      ...s,
                      x: parent.x,
                      y: parent.y,
                      width: parent.width,
                      height: parent.height,
                      snapped: false,
                      snapParentId: null,
                      snapSide: null,
                    };
                  }
                  if (s.id === parent.id) {
                    return { ...s, children: [], gridAxis: null };
                  }
                  return s;
                });

                return {
                  ...w,
                  snapped: false,
                  snapParentId: null,
                  snapSide: null,
                  x: w.x,
                  y: w.y,
                };
              } else if (siblings.length > 1) {
                // Remove from siblings & redistribute space (equal split)
                // Update siblings sizes
                const newChildren = siblings.map((s) => s.id);
                const isVertical = parent.gridAxis === "vertical";
                const count = newChildren.length;

                const updatedSibs = ws.map((s) => {
                  if (newChildren.includes(s.id)) {
                    if (isVertical) {
                      return {
                        ...s,
                        x: parent.x,
                        width: parent.width,
                        height: parent.height / count,
                        y:
                          parent.y +
                          newChildren.indexOf(s.id) * (parent.height / count),
                      };
                    } else {
                      return {
                        ...s,
                        y: parent.y,
                        height: parent.height,
                        width: parent.width / count,
                        x:
                          parent.x +
                          newChildren.indexOf(s.id) * (parent.width / count),
                      };
                    }
                  }
                  if (s.id === parent.id) {
                    return { ...s, children: newChildren };
                  }
                  return s;
                });

                // Return updated siblings and this window
                return {
                  ...w,
                  snapped: false,
                  snapParentId: null,
                  snapSide: null,
                  x: w.x,
                  y: w.y,
                };
              }
            }
            return { ...w, snapped: false, snapParentId: null, snapSide: null };
          }
          return w;
        })
      );
    }
    setDragging(null);
    setSnapPreview(null);
  };

  // Prevent default on dragover to allow dropping
  const onDragOver = (e) => e.preventDefault();

  return (
    <div
      ref={containerRef}
      className="w-screen h-screen bg-gray-900 relative overflow-hidden"
      onMouseMove={onDrag}
      onMouseUp={onDragEnd}
      onMouseLeave={onDragEnd}
    >
      {windows.map((w) => (
        <div
          key={w.id}
          className={`absolute rounded shadow-lg flex flex-col border border-gray-700`}
          style={{
            width: w.width,
            height: w.height,
            backgroundColor: w.color,
            top: w.y,
            left: w.x,
            zIndex: dragging?.id === w.id ? 1000 : 1,
            userSelect: "none",
          }}
        >
          {/* Title bar */}
          <div
            className="flex items-center justify-between bg-black bg-opacity-50 text-white px-2 cursor-move select-none"
            style={{ height: WINDOW_BAR_HEIGHT, flexShrink: 0 }}
            onMouseDown={(e) => onDragStart(e, w.id)}
          >
            <div className="font-semibold truncate select-none">Window</div>
            <button
              className="text-white font-bold px-2 hover:bg-red-600 rounded"
              onClick={() => closeWindow(w.id)}
            >
              ✕
            </button>
          </div>
          <div className="flex-grow p-2 text-white">
            <p>This is a window</p>
            <p>
              Position: ({Math.round(w.x)}, {Math.round(w.y)})<br />
              Size: ({Math.round(w.width)} x {Math.round(w.height)})
            </p>
            {w.snapped && (
              <p className="text-sm mt-1 text-green-300">
                Snapped {w.snapSide ?? ""}
              </p>
            )}
          </div>
        </div>
      ))}

      {/* Snap Preview Indicator */}
      {snapPreview && (
        <div
          className="absolute border-4 border-dashed border-blue-400 bg-blue-400 bg-opacity-20 pointer-events-none"
          style={{
            top: snapPreview.y,
            left: snapPreview.x,
            width: snapPreview.width,
            height: snapPreview.height,
            zIndex: 9999,
          }}
        ></div>
      )}

      {/* Add Window Button */}
      <button
        className="fixed bottom-6 right-6 bg-blue-600 hover:bg-blue-700 text-white rounded-full w-14 h-14 flex items-center justify-center text-4xl select-none shadow-lg"
        onClick={createWindow}
        title="Add Window"
      >
        +
      </button>
    </div>
  );
}

export default WindowTiler;
