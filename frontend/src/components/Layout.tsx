import { Suspense, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Header, MobileTabBar } from './Header'
import { Footer } from './Footer'
import { ChatWidget } from './ChatWidget'
import { CartSidebar } from './CartSidebar'
import { RatingPrompt } from './RatingPrompt'
import { recordVisit } from '../lib/feedback'
import { useStore } from '../context/StoreContext'

// Pages that are loaded on demand show this while their code arrives; the header and footer stay in place.
const pageFallback = <div className="container-shell min-h-[50vh] py-12"><div className="skeleton h-72 rounded-2xl" aria-busy="true"/></div>

export function Layout() {
  const { pathname } = useLocation()
  const { cart, cartCount } = useStore()
  // The bag stays in view on the right while browsing. It appears with the first
  // product, can be hidden, and comes back when something else is added.
  const browsing = pathname === '/' || pathname.startsWith('/shop') || pathname.startsWith('/product/')
  const [hidden, setHidden] = useState(false)
  useEffect(() => { recordVisit() }, [])
  const previousCount = useRef(cartCount)
  useEffect(() => {
    if (cartCount > previousCount.current) setHidden(false)
    previousCount.current = cartCount
  }, [cartCount])
  const showCart = browsing && cart.length > 0 && !hidden

  return <div className={`app-main min-h-screen bg-white ${showCart ? 'with-cart-sidebar' : ''}`}>
    <Header/>
    <div className="print-area xl:flex xl:items-start">
      <main className="min-w-0 flex-1"><Suspense fallback={pageFallback}><Outlet/></Suspense></main>
      {showCart && <CartSidebar onHide={() => setHidden(true)}/>}
    </div>
    <Footer/>
    <MobileTabBar/>
    <ChatWidget/>
    {!pathname.startsWith('/admin') && <RatingPrompt/>}
  </div>
}
