import { lazy, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { HomePage } from './pages/HomePage'
import { ShopPage } from './pages/ShopPage'
import { ProductPage } from './pages/ProductPage'
import { CartPage } from './pages/CartPage'
import { NotFoundPage } from './pages/NotFoundPage'

// Checkout, account and sign-in pages are loaded only when visited, so the
// storefront itself stays light.
const CheckoutPage = lazy(() => import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage })))
const OrderConfirmationPage = lazy(() => import('./pages/OrderPages').then((m) => ({ default: m.OrderConfirmationPage })))
const TrackOrderPage = lazy(() => import('./pages/OrderPages').then((m) => ({ default: m.TrackOrderPage })))
const LoginPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })))
const RegisterPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.RegisterPage })))
const ForgotPasswordPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })))
const ResetPasswordPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage })))
const AccountLayout = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.AccountLayout })))
const ProfilePage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.ProfilePage })))
const OrdersPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.OrdersPage })))
const OrderPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.OrderPage })))
const AddressesPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.AddressesPage })))
const AdminLayout = lazy(() => import('./pages/AdminOrdersPages').then((m) => ({ default: m.AdminLayout })))
const AdminOrdersPage = lazy(() => import('./pages/AdminOrdersPages').then((m) => ({ default: m.AdminOrdersPage })))
const AdminOrderPage = lazy(() => import('./pages/AdminOrdersPages').then((m) => ({ default: m.AdminOrderPage })))
const AdminChatPage = lazy(() => import('./pages/AdminChatPage').then((m) => ({ default: m.AdminChatPage })))
const AdminProductsPage = lazy(() => import('./pages/AdminManagePages').then((m) => ({ default: m.AdminProductsPage })))
const AdminPromotionsPage = lazy(() => import('./pages/AdminManagePages').then((m) => ({ default: m.AdminPromotionsPage })))
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage })))
const AdminSettingsPage = lazy(() => import('./pages/AdminManagePages').then((m) => ({ default: m.AdminSettingsPage })))

/** Start every page at the top (the router keeps the previous scroll position otherwise). */
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return null
}

export function App() {
  return (
    <>
      <ScrollToTop />
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/shop" element={<ShopPage />} />
            <Route path="/product/:slug" element={<ProductPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/order/:orderNumber" element={<OrderConfirmationPage />} />
            <Route path="/track" element={<TrackOrderPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/account" element={<AccountLayout />}>
              <Route index element={<ProfilePage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="orders/:orderNumber" element={<OrderPage />} />
              <Route path="addresses" element={<AddressesPage />} />
            </Route>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminOrdersPage />} />
              <Route path="orders/:orderNumber" element={<AdminOrderPage />} />
              <Route path="chat" element={<AdminChatPage />} />
              <Route path="products" element={<AdminProductsPage />} />
              <Route path="promotions" element={<AdminPromotionsPage />} />
              <Route path="reports" element={<AdminReportsPage />} />
              <Route path="settings" element={<AdminSettingsPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
    </>
  )
}
