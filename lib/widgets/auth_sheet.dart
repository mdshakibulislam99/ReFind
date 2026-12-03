import 'package:flutter/material.dart';
import '../models/refind_models.dart';
import '../services/supabase_image_search_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';

/// Clean modal sheet for normal Email + Password + Name account creation
/// and returning-user Email + Password sign in.
Future<UserProfile?> showAuthSheet(
  BuildContext context, {
  required ReFindStore store,
  bool initialSignUp = true,
}) {
  return showModalBottomSheet<UserProfile>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.palette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) =>
        _AuthSheetBody(store: store, initialSignUp: initialSignUp),
  );
}

class _AuthSheetBody extends StatefulWidget {
  final ReFindStore store;
  final bool initialSignUp;

  const _AuthSheetBody({required this.store, required this.initialSignUp});

  @override
  State<_AuthSheetBody> createState() => _AuthSheetBodyState();
}

class _AuthSheetBodyState extends State<_AuthSheetBody> {
  late bool _isSignUp;
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _obscurePassword = true;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _isSignUp = widget.initialSignUp;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    setState(() => _error = null);
    final cloudAuth = SupabaseImageSearchService.instance;
    if (cloudAuth.isConfigured) {
      if (_isSignUp && _nameCtrl.text.trim().length < 2) {
        setState(
          () => _error = 'Please enter your name (at least 2 characters).',
        );
        return;
      }
      if (!RegExp(
        r'^[^@\s]+@[^@\s]+\.[^@\s]+$',
      ).hasMatch(_emailCtrl.text.trim())) {
        setState(() => _error = 'Please enter a valid email address.');
        return;
      }
      if (_passwordCtrl.text.length < 6 || _passwordCtrl.text.length > 128) {
        setState(
          () => _error = 'Password must be between 6 and 128 characters.',
        );
        return;
      }
      setState(() => _submitting = true);
      try {
        final UserProfile? user;
        if (_isSignUp) {
          user = await cloudAuth.createAccount(
            name: _nameCtrl.text,
            email: _emailCtrl.text,
            password: _passwordCtrl.text,
          );
          if (user == null) {
            setState(
              () => _error =
                  'Account created. Check your email to confirm it, then sign in.',
            );
            return;
          }
        } else {
          user = await cloudAuth.signInWithPassword(
            email: _emailCtrl.text,
            password: _passwordCtrl.text,
          );
        }

        await widget.store.initializeCloudAccount(user);
        if (mounted) Navigator.of(context).pop(user);
      } catch (error) {
        if (mounted) setState(() => _error = error.toString());
      } finally {
        if (mounted) setState(() => _submitting = false);
      }
      return;
    }

    if (_isSignUp) {
      final result = widget.store.registerAccount(
        name: _nameCtrl.text,
        email: _emailCtrl.text,
        password: _passwordCtrl.text,
      );
      if (!result.ok) {
        setState(() => _error = result.error);
        return;
      }
      Navigator.of(context).pop(result.user);
    } else {
      final result = widget.store.signInWithEmail(
        email: _emailCtrl.text,
        password: _passwordCtrl.text,
      );
      if (!result.ok) {
        setState(() => _error = result.error);
        return;
      }
      Navigator.of(context).pop(result.user);
    }
  }

  String _passwordStrengthHint(String pwd) {
    if (pwd.isEmpty) return '';
    if (pwd.length < 6) return 'Use at least 6 characters';
    final hasLetter = RegExp(r'[A-Za-z]').hasMatch(pwd);
    final hasDigit = RegExp(r'[0-9]').hasMatch(pwd);
    if (pwd.length >= 10 && hasLetter && hasDigit) return 'Strong password';
    if (pwd.length >= 8 && (hasLetter && hasDigit)) return 'Good password';
    return 'Acceptable — adding numbers makes it stronger';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    final pwdHint = _isSignUp ? _passwordStrengthHint(_passwordCtrl.text) : '';

    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(20, 12, 20, 20 + bottomInset),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: p.borderStrong,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Header
            Row(
              children: [
                const ReFindMark(size: 24),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    _isSignUp ? 'Create account' : 'Sign in to ReFind',
                    style: ReFindTypography.display(
                      context,
                      size: 24,
                      weight: FontWeight.w700,
                      letterSpacing: -0.6,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: Icon(Icons.close_rounded, color: p.muted),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              _isSignUp
                  ? 'Save your reports, watchlists, and handover passes under your own account.'
                  : 'Welcome back — enter your email and password to continue.',
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
            ),

            const SizedBox(height: 16),

            // Mode Segmented Switcher
            Container(
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(13),
                border: Border.all(color: p.border),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: _ModeTab(
                      label: 'Create account',
                      active: _isSignUp,
                      onTap: () => setState(() {
                        _isSignUp = true;
                        _error = null;
                      }),
                    ),
                  ),
                  Expanded(
                    child: _ModeTab(
                      label: 'Sign in',
                      active: !_isSignUp,
                      onTap: () => setState(() {
                        _isSignUp = false;
                        _error = null;
                      }),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            if (_error != null) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: p.lost.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.lost.withValues(alpha: 0.3)),
                ),
                child: Row(
                  children: [
                    Icon(Icons.error_outline_rounded, size: 18, color: p.lost),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _error!,
                        style: ReFindTypography.body(
                          context,
                          size: 13,
                          weight: FontWeight.w500,
                          color: p.lost,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],

            if (_isSignUp) ...[
              TextField(
                controller: _nameCtrl,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                onChanged: (_) {
                  if (_error != null) setState(() => _error = null);
                },
                decoration: const InputDecoration(
                  labelText: 'Full name',
                  hintText: 'e.g. Alex Chen',
                  prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
                ),
              ),
              const SizedBox(height: 12),
            ],

            TextField(
              controller: _emailCtrl,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.email],
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
              decoration: const InputDecoration(
                labelText: 'Email',
                hintText: 'you@example.com',
                prefixIcon: Icon(Icons.mail_outline_rounded, size: 20),
              ),
            ),
            const SizedBox(height: 12),

            TextField(
              controller: _passwordCtrl,
              obscureText: _obscurePassword,
              textInputAction: TextInputAction.done,
              autofillHints: _isSignUp
                  ? const [AutofillHints.newPassword]
                  : const [AutofillHints.password],
              onChanged: (_) => setState(() {
                if (_error != null) _error = null;
              }),
              onSubmitted: (_) => _submit(),
              decoration: InputDecoration(
                labelText: 'Password',
                hintText: _isSignUp
                    ? 'At least 6 characters'
                    : 'Enter your password',
                prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
                suffixIcon: IconButton(
                  tooltip: _obscurePassword ? 'Show password' : 'Hide password',
                  onPressed: () =>
                      setState(() => _obscurePassword = !_obscurePassword),
                  icon: Icon(
                    _obscurePassword
                        ? Icons.visibility_outlined
                        : Icons.visibility_off_outlined,
                    size: 19,
                    color: p.muted,
                  ),
                ),
              ),
            ),

            if (pwdHint.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                pwdHint,
                style: ReFindTypography.body(
                  context,
                  size: 12,
                  weight: FontWeight.w500,
                  color: _passwordCtrl.text.length < 6 ? p.lost : p.found,
                ),
              ),
            ],

            const SizedBox(height: 18),

            SizedBox(
              width: double.infinity,
              height: 48,
              child: FilledButton(
                onPressed: _submitting ? null : _submit,
                style: FilledButton.styleFrom(
                  backgroundColor: p.primaryButtonBg,
                  foregroundColor: p.primaryButtonFg,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(13),
                  ),
                ),
                child: _submitting
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(
                        _isSignUp ? 'Create account' : 'Sign in',
                        style: ReFindTypography.body(
                          context,
                          size: 15,
                          weight: FontWeight.w700,
                          color: p.primaryButtonFg,
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ModeTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _ModeTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(vertical: 10),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          boxShadow: active ? p.cardShadow : const [],
        ),
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: ReFindTypography.body(
            context,
            size: 13.5,
            weight: active ? FontWeight.w700 : FontWeight.w500,
            color: active ? p.ink : p.muted,
          ),
        ),
      ),
    );
  }
}
