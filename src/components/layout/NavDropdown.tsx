import React, { useEffect, useRef, useState } from 'react';
import { onTabLinkClick } from '../../services/tabNavigation';

interface NavItem {
    id: string;
    label: string;
    icon?: React.ElementType;
    href: string;
    onClick: () => void;
    isActive?: boolean;
}

interface NavDropdownProps {
    title: string;
    items: NavItem[];
    isActive?: boolean;
}

export const NavDropdown: React.FC<NavDropdownProps> = ({ title, items, isActive }) => {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    return (
        <div
            ref={containerRef}
            className="relative h-full flex items-center"
        >
            {/* O título é link para o primeiro item do grupo: o clique esquerdo só abre o menu,
                o do meio (ou Ctrl+clique) abre essa página numa aba nova. */}
            <a
                href={items[0]?.href}
                onClick={onTabLinkClick(() => setIsOpen((prev) => !prev))}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                style={{ fontFamily: "'Trebuchet MS', Calibri, sans-serif" }}
                className={`
                    flex items-center gap-2 py-1.5 text-[15px] tracking-tight border-b-2 transition-colors duration-200
                    ${isActive || isOpen
                        ? 'text-cyan-600 font-bold border-cyan-500'
                        : 'text-slate-600 font-semibold border-transparent hover:text-cyan-600'
                    }
                `}
            >
                {title}
            </a>

            {/* Dropdown Menu */}
            <div
                className={`
                    absolute top-full left-0 pt-2 w-max min-w-48 max-w-[min(20rem,85vw)] transform transition-all duration-200 origin-top-left
                    ${isOpen ? 'opacity-100 translate-y-0 visible' : 'opacity-0 -translate-y-2 invisible'}
                `}
            >
                <div className="bg-white border border-slate-200 rounded-lg shadow-xl p-1.5 z-50">
                    {items.map((item) => (
                        <a
                            key={item.id}
                            href={item.href}
                            onClick={onTabLinkClick(() => {
                                item.onClick();
                                setIsOpen(false);
                            })}
                            className={`
                                w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium transition-all text-left
                                ${item.isActive
                                    ? 'bg-slate-100 text-slate-800 border border-slate-200'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                                }
                            `}
                        >
                            {item.icon && <item.icon size={16} className="shrink-0" />}
                            <span>{item.label}</span>
                        </a>
                    ))}
                </div>
            </div>
        </div>
    );
};
