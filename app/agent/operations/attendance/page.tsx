'use client';

import Link from 'next/link';
import { ArrowLeft, Search, SlidersHorizontal, ChevronLeft, ChevronRight, MapPin, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { OpsTableRow, OpsTableNameCol, OpsTableCol, OpsTableStatus, OpsTableContainer } from '@/components/operations/ops-table';
import { useAttendanceHistory } from '@/hooks/use-attendance';
import { useAuthStore } from '@/store/auth';
import { getActiveCompanyContext } from '@/lib/company-context';
import type { AgentAttendanceRecord } from '@/lib/api/attendance';
import { resolveAvatarSrc } from '@/lib/avatar';

type AttendanceItem = {
  id: number | string;
  name: string;
  address: string;
  checkIn: string;
  checkOut: string;
  role: string;
  zone: string;
  status: string;
  subText: string;
  active: boolean;
  avatar: string;
  date: string;
};

function mapRecord(record: AgentAttendanceRecord, userName: string, avatarUrl?: string | null): AttendanceItem {
  const lat = record.metadata?.clock_in_latitude;
  const lng = record.metadata?.clock_in_longitude;
  return {
    id: record.id,
    name: userName,
    address: lat != null && lng != null ? `${lat.toFixed(4)}, ${lng.toFixed(4)}` : 'No location data',
    checkIn: record.clock_in_at
      ? format(parseISO(record.clock_in_at), 'h:mma')
      : 'No check in record',
    checkOut: record.clock_out_at
      ? format(parseISO(record.clock_out_at), 'h:mma')
      : record.status !== 'absent'
      ? 'Still Active'
      : 'No check out record',
    role: 'Field Agent',
    zone: '—',
    status: record.status === 'present' || record.status === 'late' ? 'Present' : 'Absent',
    subText:
      record.is_late
        ? 'Late'
        : record.clock_out_at
        ? 'Checked Out'
        : record.status !== 'absent'
        ? 'Active'
        : 'Absent',
    active: !!record.clock_in_at && !record.clock_out_at,
    avatar: resolveAvatarSrc(avatarUrl ?? null),
    date: record.attendance_date,
  };
}

const PAGE_SIZE = 5;

// ─── Sidebar ──────────────────────────────────────────────────────────────────
function AttendanceSidebar({ record }: { record: AttendanceItem }) {
  return (
    <div className="flex flex-col gap-5 w-full xl:w-90 xl:shrink-0">
      {/* Info */}
      <div>
        <div className="flex flex-col sm:flex-row xl:flex-col gap-6">
          <div className="flex sm:flex-row xl:flex-row items-start gap-6">
            <div className="flex-1 space-y-4 min-w-0">
              <div>
                <h3 className="text-[17px] font-bold text-white">{record.name}</h3>
                <p className="text-[12px] text-white/65 mt-1 leading-relaxed">{record.address}</p>
              </div>
              <div>
                <p className="text-[13px] font-bold text-white mb-0.5">Date</p>
                <p className="text-[13px] text-white/65">{record.date}</p>
              </div>
              <div>
                <p className="text-[13px] font-bold text-white mb-0.5">Check In</p>
                <p className="text-[13px] text-white/65">{record.checkIn}</p>
              </div>
              <div>
                <p className="text-[13px] font-bold text-white mb-0.5">Check Out</p>
                <p className="text-[13px] text-white/65">{record.checkOut}</p>
              </div>
              <div>
                <p className="text-[13px] font-bold text-white mb-0.5">Location</p>
                <p className="text-[13px] text-white/65">{record.address}</p>
              </div>
            </div>
            <div className="shrink-0 flex flex-col items-center">
              <div className="bg-white p-2 rounded-[30px] shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)]">
                <div className="w-32 h-32 rounded-[22px] overflow-hidden shadow-md">
                  <img src={record.avatar} className="w-full h-full object-cover" alt={record.name} />
                </div>
                <div className="mt-2.5 flex flex-col items-center gap-1">
                  <p className="text-[13px] font-bold text-dash-dark">{record.name}</p>
                  <span className={`px-2.5 py-0.75 rounded-full text-[9px] font-bold ${
                    record.active ? 'bg-[#22C55E] text-white' : 'bg-[#F48243]/20 text-[#F48243]'
                  }`}>
                    {record.status}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* <div className="flex justify-center gap-3 mt-5">
          <svg width="33" height="33" viewBox="0 0 33 33" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16.2378" cy="16.2378" r="15.9878" fill="#EAEAEA" stroke="#DFDFDF" strokeWidth="0.5" />
            <path d="M13.9717 18.5035H19.2584M13.9717 14.7273H16.615" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M18.2543 23.33C21.4135 23.12 23.9299 20.5678 24.137 17.3639C24.1775 16.7369 24.1775 16.0875 24.137 15.4605C23.9299 12.2565 21.4135 9.70435 18.2543 9.49435C17.1765 9.42271 16.0512 9.42286 14.9756 9.49435C11.8164 9.70435 9.29995 12.2565 9.09289 15.4605C9.05237 16.0875 9.05237 16.7369 9.09289 17.3639C9.16831 18.5308 9.68439 19.6113 10.292 20.5236C10.6447 21.1623 10.4119 21.9595 10.0445 22.6558C9.77953 23.1579 9.64706 23.4089 9.75343 23.5903C9.85979 23.7716 10.0974 23.7774 10.5726 23.789C11.5123 23.8118 12.1459 23.5454 12.6489 23.1745C12.9342 22.9642 13.0768 22.859 13.1751 22.8469C13.2734 22.8348 13.4669 22.9145 13.8538 23.0738C14.2015 23.217 14.6052 23.3054 14.9756 23.33C16.0512 23.4015 17.1765 23.4017 18.2543 23.33Z" stroke="#2F5E71" strokeLinejoin="round" />
          </svg>
          <svg width="33" height="33" viewBox="0 0 33 33" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16.2378" cy="16.2378" r="15.9878" fill="#EAEAEA" stroke="#DFDFDF" strokeWidth="0.5" />
            <path d="M24.1674 15.4826V14.8916C24.1674 13.4268 24.1674 12.6943 23.725 12.2392C23.2825 11.7842 22.5705 11.7842 21.1464 11.7842H19.5766C18.8837 11.7842 18.878 11.7828 18.255 11.471L15.7388 10.2119C14.6882 9.68616 14.1629 9.4233 13.6033 9.44156C13.0437 9.45983 12.5357 9.75643 11.5197 10.3496L10.5923 10.891C9.84598 11.3267 9.47282 11.5446 9.26765 11.907C9.0625 12.2695 9.0625 12.7108 9.0625 13.5936V19.7994C9.0625 20.9592 9.0625 21.5392 9.32099 21.862C9.493 22.0767 9.73403 22.2211 10.0005 22.269C10.401 22.3409 10.8913 22.0546 11.8719 21.4821C12.5378 21.0933 13.1787 20.6896 13.9753 20.7991C14.6428 20.8908 15.2631 21.312 15.8597 21.6105" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M13.5942 9.44067V20.7693" stroke="#2F5E71" strokeLinejoin="round" />
            <path d="M18.8809 11.7063V14.7273" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M20.7692 16.6155C22.6085 16.6155 24.1678 18.1384 24.1678 19.9861C24.1678 21.8631 22.5831 23.1804 21.1193 24.076C21.0126 24.1363 20.8919 24.1679 20.7692 24.1679C20.6465 24.1679 20.5258 24.1363 20.4192 24.076C18.9581 23.1716 17.3706 21.8696 17.3706 19.9861C17.3706 18.1384 18.93 16.6155 20.7692 16.6155Z" stroke="#2F5E71" />
            <path d="M20.8633 20.014H20.7689M20.9577 20.014C20.9577 20.1183 20.8732 20.2028 20.7689 20.2028C20.6646 20.2028 20.5801 20.1183 20.5801 20.014C20.5801 19.9097 20.6646 19.8252 20.7689 19.8252C20.8732 19.8252 20.9577 19.9097 20.9577 20.014Z" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <svg width="33" height="33" viewBox="0 0 33 33" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16.2378" cy="16.2378" r="15.9878" fill="#EAEAEA" stroke="#DFDFDF" strokeWidth="0.5" />
            <path d="M16.6154 9.06299C20.7865 9.06299 24.1679 12.4443 24.1679 16.6154C24.1679 20.7866 20.7865 24.1679 16.6154 24.1679C12.4443 24.1679 9.06299 20.7866 9.06299 16.6154M14.281 9.43069C13.5189 9.67812 12.81 10.0434 12.1758 10.5051M10.5051 12.1757C10.0433 12.8101 9.678 13.5192 9.43057 14.2814" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M16.6157 13.5945V19.6364M19.6367 16.6154H13.5947" stroke="#2F5E71" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div> */}
      </div>

      {/* Tracking card */}
      {/* <div className="bg-dash-dark rounded-4xl p-6 shadow-2xl">
        <div className="flex items-start gap-4 mb-5">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-gray-400 font-bold mb-0.5">Check In Time</p>
            <p className="text-[15px] font-bold text-white">{record.checkIn}</p>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-gray-400 font-bold mb-0.5">Check Out Time</p>
            <p className="text-[13px] font-medium text-white/70">{record.checkOut}</p>
          </div>
          <div className={`px-3 py-1.5 rounded-full text-[10px] font-bold shrink-0 self-start ${
            record.active ? 'bg-[#1A452C] text-[#4ADE80]' : 'bg-gray-700 text-gray-300'
          }`}>
            {record.active ? 'On-Time' : 'Absent'}
          </div>
        </div>

        <div className="mb-4">
          <p className="text-[15px] font-bold text-white mb-0.5">Location (Check In)</p>
          <p className="text-[12px] text-gray-400">{record.address}</p>
        </div>

        <div className="relative h-44 w-full rounded-[18px] bg-[#e8ecef] overflow-hidden">
          <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-50">
            <defs>
              <pattern id="attpage-grid" width="36" height="36" patternUnits="userSpaceOnUse">
                <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#CBD5E1" strokeWidth="0.8" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#attpage-grid)" />
          </svg>
          <div className="absolute left-[30%] top-0 bottom-0 w-9 bg-white/60 pointer-events-none" />
          <div className="absolute top-[48%] left-0 right-0 h-8 bg-white/60 pointer-events-none" />
          <div className="absolute right-0 top-[28%] w-10 h-14 bg-[#A8D5B5]/60 pointer-events-none" />
          <div className="absolute pointer-events-none" style={{ left: '28%', top: 6 }}>
            <span className="text-[8px] font-semibold text-gray-600 block leading-tight">Dresd</span>
            <span className="text-[8px] font-semibold text-gray-600 block leading-tight">Street</span>
          </div>
          <div className="absolute right-1 top-[16%] pointer-events-none">
            <span className="text-[7px] font-semibold text-gray-500 block leading-tight">McDow</span>
            <span className="text-[7px] font-semibold text-gray-500 block leading-tight">ell Str</span>
          </div>
          <div className="absolute" style={{ left: '32%', top: '25%' }}>
            <MapPin size={20} className="text-red-500 fill-red-500 drop-shadow-md" />
          </div>
          <div className="absolute flex flex-col items-center" style={{ left: 'calc(32% - 14px)', top: '48%' }}>
            <div className="w-7 h-7 rounded-full border-2 border-white shadow-md overflow-hidden">
              <img src={record.avatar} className="w-full h-full object-cover" alt="Agent" />
            </div>
            <div className="bg-white px-2 py-0.5 rounded-lg mt-1 whitespace-nowrap shadow-md">
              <p className="text-[8px] font-bold text-dash-dark">{record.name}</p>
              <p className="text-[7px] text-gray-400">Active at Kemsi Street</p>
            </div>
          </div>
        </div>
      </div> */}
    </div>
  );
}

// ─── Row ──────────────────────────────────────────────────────────────────────
function AttendanceRow({ item, isSelected, onClick }: { item: AttendanceItem; isSelected: boolean; onClick: () => void }) {
  return (
    <OpsTableRow isSelected={isSelected} onClick={onClick} avatar={item.avatar} avatarAlt={item.name}>
      <OpsTableNameCol name={item.name} subText={item.address} isSelected={isSelected} />
      <OpsTableCol label="Check In" value={item.checkIn} isSelected={isSelected} className="hidden sm:block w-28 sm:w-32" />
      <OpsTableCol label="Check Out" value={item.checkOut} isSelected={isSelected} className="hidden md:block w-36 sm:w-40" />
      <OpsTableCol label="Zone" value={item.zone} isSelected={isSelected} className="hidden lg:block w-28 sm:w-32" />
      <OpsTableStatus
        label={item.status}
        subText={item.subText}
        isSelected={isSelected}
        badgeClass={item.status === 'Present' ? 'bg-[#2F6C0E] text-white' : 'bg-[#EF7129] text-white'}
      />
    </OpsTableRow>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AgentAttendanceListPage() {
  const today = format(new Date(), 'yyyy-MM-dd');

  const [search, setSearch]             = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'present' | 'absent'>('all');
  const [showFilters, setShowFilters]   = useState(false);
  const [page, setPage]                 = useState(1);
  const [selectedId, setSelectedId]     = useState<number | string | null>(null);
  const [fromDate, setFromDate]         = useState(today);
  const [toDate, setToDate]             = useState(today);

  const { user } = useAuthStore();
  const { apiCompanyId } = getActiveCompanyContext(user);

  const { data: historyData, isLoading } = useAttendanceHistory({
    company_id: apiCompanyId ?? undefined,
    from_date: fromDate,
    to_date: toDate,
    status: statusFilter === 'all' ? undefined : statusFilter,
    per_page: 100,
  });

  const allRecords: AttendanceItem[] = (historyData?.items ?? []).map((r) =>
    mapRecord(r, user?.name ?? 'Me', user?.avatar),
  );

  const filtered = allRecords.filter((a) =>
    a.name.toLowerCase().includes(search.toLowerCase()) ||
    a.address.toLowerCase().includes(search.toLowerCase())
  );

  const totalPages  = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated   = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const activeId = selectedId ?? (paginated[0]?.id ?? null);
  const selectedRecord = filtered.find((a) => a.id === activeId) ?? paginated[0] ?? null;

  const handleSearch = (val: string) => { setSearch(val); setPage(1); };
  const handleStatus = (s: 'all' | 'present' | 'absent') => { setStatusFilter(s); setPage(1); };

  return (
    <div className="app-workspace-bg min-h-screen p-4 md:p-6 lg:p-8">
      <div className="max-w-350 mx-auto">

        {/* Header */}
        <div className="flex flex-wrap items-center gap-4 mb-6">
          <Link href="/agent/operations?tab=attendance" className="flex items-center justify-center w-10 h-10 rounded-full bg-white shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] hover:opacity-90 transition-all">
            <ArrowLeft size={18} className="text-dash-dark" />
          </Link>
          <div>
            <h1 className="text-[22px] font-bold text-white">My Attendance</h1>
            <p className="text-[13px] text-white/65 mt-0.5">{filtered.length} records found</p>
          </div>
          {/* Date range */}
          <div className="ml-auto flex items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setPage(1); setSelectedId(null); }}
              className="bg-white border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-dash-dark outline-none focus:ring-2 focus:ring-dash-dark/10 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)]"
            />
            <span className="text-[12px] text-white/65">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1); setSelectedId(null); }}
              className="bg-white border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-dash-dark outline-none focus:ring-2 focus:ring-dash-dark/10 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)]"
            />
          </div>
        </div>

        {/* Search + Filter */}
        <div className="flex items-center gap-3 mb-4">
          <div className="relative flex-1 group">
            <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-dash-dark transition-colors" size={17} />
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Search by name......"
              className="w-full bg-white border border-gray-100 rounded-full py-3.5 pl-12 pr-5 text-[13px] text-dash-dark outline-none focus:ring-2 focus:ring-dash-dark/20 transition-all shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)]"
            />
          </div>
          <button
            onClick={() => setShowFilters((v) => !v)}
            className={`se-control flex items-center gap-2 px-5 py-3.5 text-[13px] font-bold transition-all cursor-pointer ${
              showFilters ? 'se-control-active' : ''
            }`}
          >
            <SlidersHorizontal size={14} />
            <span>Filter</span>
          </button>
        </div>

        {/* Filter Panel */}
        {showFilters && (
          <div className="se-stat-card flex flex-wrap gap-3 mb-4 p-4 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-white/75 px-1">Status</label>
              <div className="flex gap-1">
                {(['all', 'present', 'absent'] as const).map((s) => (
                  <button key={s} onClick={() => handleStatus(s)}
                    className={`px-4 py-2 rounded-full text-[12px] font-bold capitalize transition-all cursor-pointer ${
                      statusFilter === s ? 'bg-[#6FA8A6] text-dash-dark' : 'bg-white/10 border border-white/20 text-white/75 hover:bg-white/15'
                    }`}>
                    {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            {statusFilter !== 'all' && (
              <div className="flex flex-col justify-end">
                <button onClick={() => { setStatusFilter('all'); setPage(1); }}
                  className="px-4 py-2 rounded-full text-[12px] font-bold text-rose-300 hover:bg-rose-500/15 transition-all border border-rose-400/30 cursor-pointer">
                  Clear filters
                </button>
              </div>
            )}
          </div>
        )}

        {/* List + Sidebar */}
        <div className="flex flex-col xl:flex-row gap-6">

          {/* List */}
          <OpsTableContainer className="flex-1 min-w-0 flex flex-col h-140">
            {/* Scrollable rows */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 size={24} className="animate-spin text-gray-400" />
                </div>
              ) : paginated.length === 0 ? (
                <div className="py-16 text-center text-gray-400 text-[14px] font-medium">No records match your search.</div>
              ) : (
                <div className="space-y-3">
                  {paginated.map((item) => (
                    <AttendanceRow
                      key={item.id}
                      item={item}
                      isSelected={activeId === item.id}
                      onClick={() => setSelectedId(item.id)}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="shrink-0 flex items-center justify-between mt-4 pt-5 border-t border-gray-100">
                <p className="text-[12px] text-gray-400">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1} to {Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length}
                </p>
                <div className="flex items-center gap-1">
                  <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}
                    className="flex items-center justify-center w-9 h-9 rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
                    <ChevronLeft size={15} />
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                    <button key={p} onClick={() => setPage(p)}
                      className={`w-9 h-9 rounded-full text-[13px] font-bold transition-all ${p === currentPage ? 'bg-dash-dark text-white shadow-sm' : 'text-gray-400 hover:bg-gray-100'}`}>
                      {p}
                    </button>
                  ))}
                  <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}
                    className="flex items-center justify-center w-9 h-9 rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all">
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            )}
          </OpsTableContainer>

          {/* Sidebar */}
          {selectedRecord ? (
            <AttendanceSidebar record={selectedRecord} />
          ) : (
            <div className="flex items-center justify-center w-full xl:w-90 xl:shrink-0 h-40 text-white/65 text-[13px]">
              Select a record to view details
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
