"use client";

import React from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { DndItem } from "@/types/operations";
import type { ProjectSubtask } from "@/lib/tasks/project-checklist";
import { TaskCard } from "./task-card";
import { Plus } from "lucide-react";

interface TaskColumnProps {
  id: string;
  title: string;
  color: string;
  items: DndItem[];
  onOpenCreateTask?: () => void;
  canDrag?: boolean;
  observerDragAllowed?: boolean;
  checklistUserId?: string;
  onToggleSubtask?: (taskId: string, subtaskId: string) => void;
  onAddSubtask?: (taskId: string, title: string) => void;
  onReorderSubtasks?: (taskId: string, subtasks: ProjectSubtask[]) => void;
  onTaskClick?: (item: DndItem) => void;
  onTaskEdit?: (item: DndItem) => void;
  onTaskDelete?: (item: DndItem) => void;
  onMarkCompleted?: (item: DndItem) => void;
  onViewMap?: (item: DndItem) => void;
}

export function TaskColumn({
  id,
  title,
  color,
  items,
  onOpenCreateTask,
  canDrag = true,
  observerDragAllowed = false,
  checklistUserId,
  onToggleSubtask,
  onAddSubtask,
  onReorderSubtasks,
  onTaskClick,
  onTaskEdit,
  onTaskDelete,
  onMarkCompleted,
  onViewMap,
}: TaskColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div className="flex flex-col relative h-full">
      {/* Column Header */}
      <div
        className="rounded-t-[24px] px-5 pt-2.5 pb-7 flex gap-2.5 items-center"
        style={{ backgroundColor: color }}
      >
        <h3 className="text-white font-medium text-[13px]">{title}</h3>
        <div
          className="rounded-full min-w-6 h-6 px-1.5 flex items-center justify-center font-bold text-[11px] bg-white"
          style={{ color }}
        >
          {items.length}
        </div>
      </div>

      {/* Droppable Body */}
      <div
        ref={setNodeRef}
        className={`flex-1 relative z-10 -mt-7 transition-colors duration-200 min-h-[260px] flex flex-col ${
          isOver
            ? "bg-gray-100/50 rounded-[22px] ring-2 ring-inset ring-gray-200"
            : ""
        }`}
      >
        <SortableContext
          items={items.map((i) => i.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="pt-1.5">
            {items.map((item) => (
              <TaskCard
                checklistUserId={checklistUserId}
                onToggleSubtask={onToggleSubtask}
                onAddSubtask={onAddSubtask}
                onReorderSubtasks={onReorderSubtasks}
                key={item.id}
                item={item}
                dragDisabled={!canDrag}
                observerDragAllowed={observerDragAllowed}
                onClick={onTaskClick}
                onEdit={onTaskEdit}
                onDelete={onTaskDelete}
                onMarkCompleted={onMarkCompleted}
                onViewMap={onViewMap}
              />
            ))}
          </div>
        </SortableContext>

        {/* Add Card Manually */}
        {onOpenCreateTask && (
          <button
            type="button"
            onClick={onOpenCreateTask}
            className="w-full flex items-center justify-between px-2 py-2 text-white/75 hover:text-white transition-colors group mt-3 cursor-pointer"
          >
            <span className="text-xs font-medium">Add Card Manually</span>
            <div className="w-5.5 h-5.5 rounded-full border border-white/30 flex items-center justify-center group-hover:border-white transition-colors">
              <Plus size={12} />
            </div>
          </button>
        )}
      </div>
    </div>
  );
}
