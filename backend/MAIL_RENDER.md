# Email OTP trên Render Free

Render Free chặn SMTP 465/587. Dùng Brevo HTTPS API cho cả đăng ký và quên mật khẩu.

1. Tạo tài khoản Brevo, xác minh sender trong Settings / Senders, Domains & Dedicated IPs. Hoàn tất kích hoạt transactional email nếu được yêu cầu. Với email Gmail, Brevo có thể thay miền gửi bằng brevosend.com; dùng domain riêng đã xác thực để cải thiện khả năng nhận thư.
2. Tạo API key trong SMTP & API / API Keys (không dùng SMTP key).
3. Trong Environment của backend Render thêm:

```env
MAIL_PROVIDER=brevo
BREVO_API_KEY=<API key thật>
MAIL_FROM_EMAIL=<địa chỉ sender đã xác minh>
```

4. Deploy bản code mới rồi thử đăng ký bằng email chưa tồn tại. Kiểm tra Transactional / Logs trong Brevo nếu chưa nhận thư. API chấp nhận email chưa bảo đảm email vào inbox.

Các biến SMTP không được sử dụng khi MAIL_PROVIDER=brevo. Không commit API key vào repo hoặc đặt trong frontend.

Tài liệu: https://developers.brevo.com/reference/send-transac-email
