'use client'
import dynamic from 'next/dynamic'
const Trading3D = dynamic(() => import('./trading3d'), { ssr: false, loading: () => <div className="td-3d td-3d-loading">A montar o piso de trading…</div> })
export function TradingScene() { return <Trading3D /> }
