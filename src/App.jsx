import React, { useState, useRef, useEffect } from "react";

const SNAP_DISTANCE = 30;
const WINDOW_BAR_HEIGHT = 30;

function randomColor() {
  const r = 150 + Math.floor(Math.random() * 105);
  const g = 150 + Math.floor(Math.random() * 105);
  const b = 150 + Math.floor(Math.random() * 105);
  return `rgb(${r},${g},${b})`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function isLongerAxis(container) {
  return container.width >= container.height ? "horizontal" : "vertical";
}

export default function App() {
  const [windows, setWindows] = useState([]);
  const [dragInfo, setDragInfo] = useState(null);
  const [snapPreview, setSnapPreview] = useState(null);

  const [screenSize, setScreenSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  useEffect(() => {
    function onResize() {
      setScreenSize({ width: window.innerWidth, height: window.innerHeight });
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  function createWindow() {
    const id = crypto.randomUUID();
    const width = 300;
    const height = 200;
    const x = Math.random() * (screenSize.width - width - 40) + 20;
    const y = Math.random() * (screenSize.height - height - 40) + 20;
    setWindows((ws) => [
      ...ws,
      {
        id,
        x,
        y,
        width,
        height,
        color: randomColor(),
        snapped: false,
        snapParentId: null,
        snapSide: null,
        children: [],
        gridAxis: null,
      },
    ]);
  }

  // Close window logic (handle snap adjustments)
  function closeWindow(id) {
    setWindows((ws) => {
      const win = ws.find((w) => w.id === id);
      if (!win) return ws;

      if (!win.snapped) {
        // Floating window close
        return ws.filter((w) => w.id !== id);
      }

      // Snapped window close:
      const parent = ws.find((w) => w.id === win.snapParentId);
      if (!parent) return ws.filter((w) => w.id !== id);

      // Remove this window from parent's children
      const siblings = ws.filter(
        (w) => w.snapParentId === parent.id && w.id !== id
      );

      if (siblings.length === 0) {
        // No siblings left: remove window and container parent
        return ws.filter((w) => w.id !== id && w.id !== parent.id);
      }

      if (siblings.length === 1) {
        // Promote single sibling to floating; remove container
        const sibling = siblings[0];
        return ws
          .filter((w) => w.id !== id && w.id !== parent.id)
          .map((w) =>
            w.id === sibling.id
              ? {
                  ...w,
                  snapped: false,
                  snapParentId: null,
                  snapSide: null,
                  x: parent.x,
                  y: parent.y,
                  width: parent.width,
                  height: parent.height,
                }
              : w
          );
      }

      // Multiple siblings: redistribute evenly
      const count = siblings.length;
      const isVertical = parent.gridAxis === "vertical";

      const updatedSiblings = siblings.map((s, idx) => ({
        ...s,
        x: isVertical ? parent.x : parent.x + (idx * parent.width) / count,
        y: isVertical ? parent.y + (idx * parent.height) / count : parent.y,
        width: isVertical ? parent.width : parent.width / count,
        height: isVertical ? parent.height / count : parent.height,
      }));

      return ws
        .filter((w) => w.id !== id && !siblings.some((s) => s.id === w.id))
        .concat(updatedSiblings)
        .map((w) =>
          w.id === parent.id ? { ...w, children: siblings.map((s) => s.id) } : w
        );
    });
  }

  // Drag start handler
  function onDragStart(e, id) {
    e.preventDefault();
    const win = windows.find((w) => w.id === id);
    if (!win) return;
    setDragInfo({
      id,
      offsetX: e.clientX - win.x,
      offsetY: e.clientY - win.y,
    });
  }

  // Allowed snap sides depend on parent container (rules 11 & 12)
  function allowedSnapSides(win) {
    if (!win.snapParentId) return ["left", "right", "top", "bottom"];

    const parent = windows.find((w) => w.id === win.snapParentId);
    if (!parent) return ["left", "right", "top", "bottom"];

    if (!parent.gridAxis) return ["left", "right", "top", "bottom"];

    const longerAxis = isLongerAxis(parent);
    return longerAxis === "horizontal" ? ["top", "bottom"] : ["left", "right"];
  }

  // Dragging with snap preview logic
  function onDrag(e) {
    if (!dragInfo) return;
    e.preventDefault();

    let newX = e.clientX - dragInfo.offsetX;
    let newY = e.clientY - dragInfo.offsetY;

    newX = clamp(newX, 0, screenSize.width);
    newY = clamp(newY, 0, screenSize.height);

    setWindows((ws) =>
      ws.map((w) => (w.id === dragInfo.id ? { ...w, x: newX, y: newY } : w))
    );

    const mouseX = e.clientX;
    const mouseY = e.clientY;
    const draggedId = dragInfo.id;

    const draggedWin = windows.find((w) => w.id === draggedId);
    if (!draggedWin) return;

    const allowedSides = allowedSnapSides(draggedWin);

    // Nested snapped windows for preview
    const snappedWindows = windows.filter(
      (w) => w.snapped && w.id !== draggedId
    );

    let preview = null;

    function inRange(val, start, end) {
      return val >= start && val <= end;
    }

    // Prioritize nested snapping preview
    for (const snapWin of snappedWindows) {
      const { x, y, width, height } = snapWin;

      if (
        allowedSides.includes("left") &&
        inRange(mouseY, y, y + height) &&
        Math.abs(mouseX - x) <= SNAP_DISTANCE
      ) {
        preview = {
          windowId: snapWin.id,
          side: "left",
          rect: { x, y, width: width / 2, height },
        };
        break;
      }
      if (
        allowedSides.includes("right") &&
        inRange(mouseY, y, y + height) &&
        Math.abs(mouseX - (x + width)) <= SNAP_DISTANCE
      ) {
        preview = {
          windowId: snapWin.id,
          side: "right",
          rect: { x: x + width / 2, y, width: width / 2, height },
        };
        break;
      }
      if (
        allowedSides.includes("top") &&
        inRange(mouseX, x, x + width) &&
        Math.abs(mouseY - y) <= SNAP_DISTANCE
      ) {
        preview = {
          windowId: snapWin.id,
          side: "top",
          rect: { x, y, width, height: height / 2 },
        };
        break;
      }
      if (
        allowedSides.includes("bottom") &&
        inRange(mouseX, x, x + width) &&
        Math.abs(mouseY - (y + height)) <= SNAP_DISTANCE
      ) {
        preview = {
          windowId: snapWin.id,
          side: "bottom",
          rect: { x, y: y + height / 2, width, height: height / 2 },
        };
        break;
      }
    }

    // If no nested preview, check screen edges for floating windows only
    if (!preview && !draggedWin.snapped) {
      if (allowedSides.includes("left") && mouseX <= SNAP_DISTANCE) {
        preview = {
          windowId: null,
          side: "left",
          rect: {
            x: 0,
            y: 0,
            width: screenSize.width / 2,
            height: screenSize.height,
          },
        };
      } else if (
        allowedSides.includes("right") &&
        mouseX >= screenSize.width - SNAP_DISTANCE
      ) {
        preview = {
          windowId: null,
          side: "right",
          rect: {
            x: screenSize.width / 2,
            y: 0,
            width: screenSize.width / 2,
            height: screenSize.height,
          },
        };
      } else if (allowedSides.includes("top") && mouseY <= SNAP_DISTANCE) {
        preview = {
          windowId: null,
          side: "top",
          rect: {
            x: 0,
            y: 0,
            width: screenSize.width,
            height: screenSize.height / 2,
          },
        };
      } else if (
        allowedSides.includes("bottom") &&
        mouseY >= screenSize.height - SNAP_DISTANCE
      ) {
        preview = {
          windowId: null,
          side: "bottom",
          rect: {
            x: 0,
            y: screenSize.height / 2,
            width: screenSize.width,
            height: screenSize.height / 2,
          },
        };
      }
    }

    setSnapPreview(preview);
  }

  // On drag end, snap or float window accordingly
  function onDragEnd() {
    if (!dragInfo) return;
    const id = dragInfo.id;

    if (!snapPreview) {
      // No snap - set window to floating
      setWindows((ws) =>
        ws.map((w) =>
          w.id === id
            ? {
                ...w,
                snapped: false,
                snapParentId: null,
                snapSide: null,
              }
            : w
        )
      );
      setDragInfo(null);
      return;
    }

    const { windowId: parentId, side, rect } = snapPreview;

    setWindows((ws) => {
      const win = ws.find((w) => w.id === id);
      if (!win) return ws;

      // Remove window from any old parent's children
      let updatedWs = ws.map((w) => {
        if (w.children.includes(id)) {
          return { ...w, children: w.children.filter((c) => c !== id) };
        }
        return w;
      });

      if (parentId === null) {
        // Snap to screen edge: create or reuse container for that half

        // Try to find existing container that matches snap rect
        const existingContainer = updatedWs.find(
          (w) =>
            w.children.length > 0 &&
            w.x === rect.x &&
            w.y === rect.y &&
            w.width === rect.width &&
            w.height === rect.height &&
            !w.snapped
        );

        let containerId;
        let container;

        if (existingContainer) {
          containerId = existingContainer.id;
          container = existingContainer;
        } else {
          containerId = crypto.randomUUID();
          container = {
            id: containerId,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            color: "transparent",
            snapped: false,
            snapParentId: null,
            snapSide: null,
            children: [],
            gridAxis:
              side === "left" || side === "right" ? "vertical" : "horizontal",
          };
          updatedWs.push(container);
        }

        // Add window as child of container
        const newChildren = [...container.children, id];
        const count = newChildren.length;
        const isVertical = container.gridAxis === "vertical";

        updatedWs = updatedWs.map((w) => {
          if (w.id === containerId) {
            return { ...w, children: newChildren };
          }
          if (newChildren.includes(w.id)) {
            const idx = newChildren.indexOf(w.id);
            return {
              ...w,
              snapped: true,
              snapParentId: containerId,
              snapSide: null,
              x: isVertical
                ? container.x
                : container.x + (idx * container.width) / count,
              y: isVertical
                ? container.y + (idx * container.height) / count
                : container.y,
              width: isVertical ? container.width : container.width / count,
              height: isVertical ? container.height / count : container.height,
            };
          }
          return w;
        });

        return updatedWs;
      }

      // Nested snap inside snapped window
      const parent = updatedWs.find((w) => w.id === parentId);
      if (!parent) return updatedWs;

      const newChildren = parent.children.includes(id)
        ? parent.children
        : [...parent.children, id];

      // Determine new grid axis for parent after snap
      const newGridAxis =
        side === "left" || side === "right" ? "vertical" : "horizontal";

      const count = newChildren.length;
      const isVertical = newGridAxis === "vertical";

      updatedWs = updatedWs.map((w) => {
        if (newChildren.includes(w.id)) {
          const idx = newChildren.indexOf(w.id);
          return {
            ...w,
            snapped: true,
            snapParentId: parent.id,
            snapSide: null,
            x: isVertical ? parent.x : parent.x + (idx * parent.width) / count,
            y: isVertical ? parent.y + (idx * parent.height) / count : parent.y,
            width: isVertical ? parent.width : parent.width / count,
            height: isVertical ? parent.height / count : parent.height,
          };
        }
        if (w.id === parent.id) {
          return { ...w, children: newChildren, gridAxis: newGridAxis };
        }
        return w;
      });

      return updatedWs;
    });

    setDragInfo(null);
    setSnapPreview(null);
  }

  return (
    <div
      className="w-screen h-screen bg-gray-900 relative select-none overflow-hidden"
      onMouseMove={onDrag}
      onMouseUp={onDragEnd}
      onMouseLeave={onDragEnd}
    >
      {windows.map((win) => {
        if (win.children.length > 0) {
          // Container window - render transparent div for layout only
          return (
            <div
              key={win.id}
              style={{
                position: "absolute",
                top: win.y,
                left: win.x,
                width: win.width,
                height: win.height,
                backgroundColor: "transparent",
                border: "1px solid rgba(255,255,255,0.1)",
                boxSizing: "border-box",
                pointerEvents: "none",
                zIndex: 500,
              }}
            />
          );
        }

        // Individual window
        return (
          <div
            key={win.id}
            className="absolute rounded-md shadow-lg flex flex-col border border-gray-700"
            style={{
              top: win.y,
              left: win.x,
              width: win.width,
              height: win.height,
              backgroundColor: win.color,
              cursor: dragInfo?.id === win.id ? "grabbing" : "default",
              userSelect: "none",
              zIndex: win.snapped ? 900 : 1000,
            }}
          >
            <div
              className="flex justify-between items-center bg-gray-800 px-2 h-[30px] cursor-grab rounded-t-md"
              onMouseDown={(e) => onDragStart(e, win.id)}
            >
              <span className="text-white select-none text-sm">Window</span>
              <button
                onClick={() => closeWindow(win.id)}
                className="text-white hover:text-red-400 px-2"
                title="Close window"
              >
                &times;
              </button>
            </div>
            <div className="flex-grow p-2 text-white">Content</div>
          </div>
        );
      })}

      {/* Snap preview indicator */}
      {snapPreview && (
        <div
          className="absolute border-4 border-dashed border-blue-400 bg-blue-400 bg-opacity-30 pointer-events-none"
          style={{
            top: snapPreview.rect.y,
            left: snapPreview.rect.x,
            width: snapPreview.rect.width,
            height: snapPreview.rect.height,
            zIndex: 9999,
          }}
        />
      )}

      {/* Add window button */}
      <button
        onClick={createWindow}
        className="fixed bottom-6 right-6 bg-blue-600 hover:bg-blue-700 text-white rounded-full w-14 h-14 flex items-center justify-center text-4xl select-none shadow-lg z-[99999]"
        title="Add Window"
      >
        +
      </button>
    </div>
  );
}
