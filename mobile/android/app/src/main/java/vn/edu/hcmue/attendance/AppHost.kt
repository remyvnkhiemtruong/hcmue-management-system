package vn.edu.hcmue.attendance

import android.view.View
import androidx.appcompat.app.AppCompatActivity

enum class NavRoute(val title: String) {
    DASHBOARD("Tổng quan"),
    STUDENTS("Danh sách sinh viên"),
    RFID_HISTORY("Lịch sử cập nhật thẻ"),
    ATTENDANCE("Buổi điểm danh"),
    ACTIVITIES("Hoạt động tình nguyện"),
    VOLUNTEER_RESULTS("Kết quả & Ngày tình nguyện"),
    PORTAL("Cổng đăng ký tình nguyện"),
    VOLUNTEER_LOOKUP("Tra cứu ngày tình nguyện"),
    ROOMS("Đăng ký mượn phòng"),
    DEVICES("Quản lý thiết bị"),
    AUDIT_LOGS("Nhật ký hệ thống"),
    ACCOUNTS("Quản lý tài khoản"),
    SETTINGS("Cài đặt & Tài khoản"),
}

interface AppHost {
    val activity: AppCompatActivity
    val api: ApiClient
    fun navigateTo(route: NavRoute)
    fun launchQrScanner(onResult: (String) -> Unit)
    fun setNfcHandler(handler: ((String) -> Unit)?)
    fun vibrate(success: Boolean)
    fun onLoggedOut()
}

interface FeatureScreen {
    fun buildView(): View
    fun onDestroy() {}
}
